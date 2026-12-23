#!/usr/bin/env python3
"""Fetch live Great Britain electricity generation mix and per-station BMU outputs.

Milestone 2 fetcher — Python 3.12+ standard library only so scheduled GitHub
Actions runs stay fast with zero package installs.

Live station outputs are derived by:
1. Computing current GB (settlementDate, settlementPeriod) in Europe/London.
2. Linearly interpolating Elexon Physical Notifications (PN) at current UTC time.
3. Overlaying active Bid-Offer Acceptances (BOALF), where the highest
   acceptanceNumber strictly overrides earlier acceptances on overlapping segments.
4. Aggregating BMUs to stations using pre-baked `site/static/stations.json` and
   logging any active unmapped generation BMUs exceeding 20 MW.
"""

from __future__ import annotations

import argparse
import http.client
import json
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from scripts.utils.settlement import (
    LONDON_TZ,
    previous_settlement_period,
    settlement_period_window,
    utc_to_settlement,
)

ELEXON_BASE = "https://data.elexon.co.uk/bmrs/api/v1"
ELEXON_OUTTURN_URL = f"{ELEXON_BASE}/generation/outturn/current"
PVLIVE_BASE = "https://api.pvlive.uk/pvlive/api/v4"
CARBON_REGIONAL_URL = "https://api.carbonintensity.org.uk/regional"
NESO_CKAN_BASE = "https://api.neso.energy/api/3/action"
NESO_CONSTRAINTS_RESOURCE_ID = "38a18ec1-9e40-465d-93fb-301e80fd1352"
NESO_EMBEDDED_RESOURCE_ID = "db6c038f-98af-4570-ab60-24d71ebd0ae5"

NESO_BOUNDARY_GROUPS: dict[str, dict[str, str]] = {
    "SCOTEX": {"id": "B6", "tier": "primary", "name": "B6 — Scotland–England"},
    "SSEN_S": {"id": "B2", "tier": "secondary", "name": "B2 — North Scotland"},
    "SSE_SP2": {"id": "B4", "tier": "secondary", "name": "B4 — Upper Scotland"},
    "NKILGRMO": {"id": "B5", "tier": "secondary", "name": "B5 — West Scotland"},
    "SSHARN3": {"id": "B7", "tier": "secondary", "name": "B7 — Upper North England"},
    "FLOWSTH": {"id": "B7a", "tier": "secondary", "name": "B7a — North England"},
    "HARSPNBLY": {"id": "B8", "tier": "secondary", "name": "B8 — North Midlands"},
    "GM_SNOW5A": {"id": "B9", "tier": "secondary", "name": "B9 — North Wales & Mersey"},
    "ESTEX": {"id": "EC5", "tier": "secondary", "name": "EC5 — East Coast Export"},
    "CANDUNEX": {"id": "B14", "tier": "secondary", "name": "B14 — South East / Kent"},
}

GSP_GROUP_TO_REGION_ID: dict[str, int] = {
    "_P": 1,
    "_N": 2,
    "_G": 3,
    "_F": 4,
    "_M": 5,
    "_D": 6,
    "_K": 7,
    "_E": 8,
    "_B": 9,
    "_A": 10,
    "_L": 11,
    "_H": 12,
    "_C": 13,
    "_J": 14,
}

# Sheffield Solar PV_Live PES ID (10-23) -> Carbon Intensity / NESO DNO Region ID (1-14)
PVLIVE_PES_TO_REGION_ID: dict[int, int] = {
    10: 10,  # _A East England (UKPN)
    11: 9,  # _B East Midlands (NGED)
    12: 13,  # _C London (UKPN)
    13: 6,  # _D North Wales & Merseyside (SPEN)
    14: 8,  # _E West Midlands (NGED)
    15: 4,  # _F North East England (NPG)
    16: 3,  # _G North West England (ENWL)
    17: 1,  # _P North Scotland (SSEN)
    18: 2,  # _N South Scotland (SPEN)
    19: 14,  # _J South East England (UKPN)
    20: 12,  # _H South England (SSEN)
    21: 7,  # _K South Wales (NGED)
    22: 11,  # _L South West England (NGED)
    23: 5,  # _M Yorkshire (NPG)
}

REMIT_CAUSE_LABELS: dict[str, str] = {
    "B18": "Unplanned failure",
    "B19": "Planned maintenance",
    "B20": "Shutdown",
}

STATIONS_STATIC_PATH = REPO_ROOT / "site" / "static" / "stations.json"
GSPS_STATIC_PATH = REPO_ROOT / "site" / "static" / "gsps.json"
FLOW_MODEL_STATIC_PATH = REPO_ROOT / "site" / "static" / "flow_model.json"
OUTPUT_PATH = REPO_ROOT / "site" / "data" / "live.json"
HISTORY_OUTPUT_PATH = REPO_ROOT / "site" / "data" / "history.json"
HISTORY_WINDOW_HOURS = 24
HISTORY_MIN_GAP_SECONDS = 300  # Deduplicate points within 5 minutes

REQUEST_TIMEOUT_SECONDS = 30
MAX_RETRIES = 3
RETRY_BACKOFF_SECONDS = 2.0
UNMAPPED_BMU_THRESHOLD_MW = 20.0

# Human-readable labels and groupings for Elexon FUELINST / outturn fuel codes.
FUEL_METADATA: dict[str, tuple[str, str]] = {
    "WIND": ("Wind", "renewable"),
    "SOLAR": ("Solar", "renewable"),
    "NPSHYD": ("Hydro", "renewable"),
    "NUCLEAR": ("Nuclear", "low_carbon"),
    "BIOMASS": ("Biomass", "low_carbon"),
    "CCGT": ("Gas (CCGT)", "fossil"),
    "OCGT": ("Gas (OCGT)", "fossil"),
    "COAL": ("Coal", "fossil"),
    "OIL": ("Oil", "fossil"),
    "PS": ("Pumped Storage", "storage"),
    "BESS": ("Battery Storage", "storage"),
    "OTHER": ("Other", "other"),
    "INTFR": ("IFA (France)", "interconnector"),
    "INTIFA2": ("IFA2 (France)", "interconnector"),
    "INTELEC": ("ElecLink (France)", "interconnector"),
    "INTNED": ("BritNed (Netherlands)", "interconnector"),
    "INTNEM": ("Nemo Link (Belgium)", "interconnector"),
    "INTNSL": ("North Sea Link (Norway)", "interconnector"),
    "INTVKL": ("Viking Link (Denmark)", "interconnector"),
    "INTIRL": ("Moyle (N. Ireland)", "interconnector"),
    "INTEW": ("East–West (Ireland)", "interconnector"),
    "INTGRNL": ("Greenlink (Ireland)", "interconnector"),
}

RENEWABLE_CATEGORIES = {"renewable"}
LOW_CARBON_CATEGORIES = {"renewable", "low_carbon"}


def _to_float(value: Any, decimals: int | None = None) -> float | None:
    if value is None:
        return None
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(num):
        return None
    return round(num, decimals) if decimals is not None else num


def _to_int(value: Any) -> int | None:
    if value is None:
        return None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _parse_iso_utc(value: Any) -> datetime | None:
    if not value or not isinstance(value, str):
        return None
    text = value.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None
    if dt.tzinfo is None:
        return dt.replace(tzinfo=UTC)
    return dt.astimezone(UTC)


def _classify_fuel(fuel_code: str) -> tuple[str, str]:
    code = fuel_code.upper().strip()
    if code in FUEL_METADATA:
        return FUEL_METADATA[code]
    if code.startswith("INT"):
        return (f"Interconnector ({code[3:] or code})", "interconnector")
    return (code.title(), "other")


def fetch_json(url: str) -> Any:
    """Fetch JSON from an HTTP endpoint with simple retry/backoff."""
    headers = {
        "Accept": "application/json",
        "User-Agent": "gb-electricity-grid-map/0.2 (+https://github.com)",
    }
    last_error: Exception | None = None

    for attempt in range(1, MAX_RETRIES + 1):
        request = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(
                request, timeout=REQUEST_TIMEOUT_SECONDS
            ) as response:
                charset = response.headers.get_content_charset() or "utf-8"
                payload = response.read().decode(charset)
                return json.loads(payload)
        except urllib.error.HTTPError as exc:
            last_error = exc
            # Do not waste retries on deterministic client errors (except 408 / 429)
            if 400 <= exc.code < 500 and exc.code not in (408, 429):
                break
            if attempt < MAX_RETRIES:
                delay = RETRY_BACKOFF_SECONDS * attempt
                print(
                    f"Attempt {attempt}/{MAX_RETRIES} failed for {url} ({exc}); "
                    f"retrying in {delay:.1f}s...",
                    file=sys.stderr,
                )
                time.sleep(delay)
        except (
            urllib.error.URLError,
            http.client.HTTPException,
            TimeoutError,
            OSError,
            json.JSONDecodeError,
        ) as exc:
            last_error = exc
            if attempt < MAX_RETRIES:
                delay = RETRY_BACKOFF_SECONDS * attempt
                print(
                    f"Attempt {attempt}/{MAX_RETRIES} failed for {url} ({exc}); "
                    f"retrying in {delay:.1f}s...",
                    file=sys.stderr,
                )
                time.sleep(delay)

    raise RuntimeError(
        f"Failed to fetch {url} after {MAX_RETRIES} attempts: {last_error}"
    ) from last_error


def _extract_records(raw_payload: Any) -> list[dict[str, Any]]:
    if isinstance(raw_payload, dict) and isinstance(raw_payload.get("data"), list):
        return [r for r in raw_payload["data"] if isinstance(r, dict)]
    if isinstance(raw_payload, list):
        return [r for r in raw_payload if isinstance(r, dict)]
    return []


def interpolate_segment(
    target_utc: datetime,
    time_from: datetime,
    level_from: float,
    time_to: datetime,
    level_to: float,
) -> float:
    """Linearly interpolate a MW level between (time_from, level_from) and (time_to, level_to)."""
    span = (time_to - time_from).total_seconds()
    if span <= 0:
        return level_to
    fraction = (target_utc - time_from).total_seconds() / span
    fraction = max(0.0, min(1.0, fraction))
    return level_from + (level_to - level_from) * fraction


def _bmu_key(record: dict[str, Any]) -> tuple[str, str]:
    elexon_id = str(record.get("bmUnit") or "").strip().upper()
    ngc_id = str(record.get("nationalGridBmUnit") or "").strip().upper()
    return elexon_id, ngc_id


def compute_bmu_outputs(
    pn_records: list[dict[str, Any]],
    boalf_records: list[dict[str, Any]],
    target_utc: datetime,
) -> dict[str, dict[str, Any]]:
    """Derive live per-BMU MW from PN linear interpolation + BOALF acceptance overlay.

    Where multiple BOALF acceptances overlap a BMU at `target_utc`, the segment
    with the highest `acceptanceNumber` strictly overrides earlier acceptances.
    """
    pn_by_bmu: dict[str, list[dict[str, Any]]] = {}
    ngc_lookup: dict[str, str] = {}
    ngc_to_canonical: dict[str, str] = {}

    for rec in pn_records:
        elexon_id, ngc_id = _bmu_key(rec)
        key = elexon_id or ngc_id
        if not key:
            continue
        t_from = _parse_iso_utc(rec.get("timeFrom"))
        t_to = _parse_iso_utc(rec.get("timeTo"))
        l_from = _to_float(rec.get("levelFrom"))
        l_to = _to_float(rec.get("levelTo"))
        if t_from is None or t_to is None or l_from is None or l_to is None:
            continue
        pn_by_bmu.setdefault(key, []).append(
            {
                "t_from": t_from,
                "t_to": t_to,
                "l_from": l_from,
                "l_to": l_to,
            }
        )
        if ngc_id:
            ngc_lookup[key] = ngc_id
            if elexon_id:
                ngc_to_canonical[ngc_id] = elexon_id

    boalf_by_bmu: dict[str, list[dict[str, Any]]] = {}
    for rec in boalf_records:
        elexon_id, ngc_id = _bmu_key(rec)
        key = elexon_id or ngc_to_canonical.get(ngc_id, "") or ngc_id
        if not key:
            continue
        t_from = _parse_iso_utc(rec.get("timeFrom"))
        t_to = _parse_iso_utc(rec.get("timeTo"))
        l_from = _to_float(rec.get("levelFrom"))
        l_to = _to_float(rec.get("levelTo"))
        acc_num = _to_int(rec.get("acceptanceNumber"))
        if (
            t_from is None
            or t_to is None
            or l_from is None
            or l_to is None
            or acc_num is None
        ):
            continue
        boalf_by_bmu.setdefault(key, []).append(
            {
                "t_from": t_from,
                "t_to": t_to,
                "l_from": l_from,
                "l_to": l_to,
                "acceptance_number": acc_num,
                "so_flag": bool(rec.get("soFlag")),
            }
        )
        if ngc_id and key not in ngc_lookup:
            ngc_lookup[key] = ngc_id

    all_keys = set(pn_by_bmu) | set(boalf_by_bmu)
    outputs: dict[str, dict[str, Any]] = {}

    for key in all_keys:
        fpn_mw: float | None = None
        pn_matches = [
            seg
            for seg in pn_by_bmu.get(key, [])
            if seg["t_from"] <= target_utc <= seg["t_to"]
        ]
        if pn_matches:
            # Prefer a segment that starts at target_utc or extends furthest forward.
            pn_matches.sort(key=lambda s: (s["t_from"], s["t_to"]))
            seg = pn_matches[-1]
            fpn_mw = interpolate_segment(
                target_utc, seg["t_from"], seg["l_from"], seg["t_to"], seg["l_to"]
            )

        boalf_matches = [
            seg
            for seg in boalf_by_bmu.get(key, [])
            if seg["t_from"] <= target_utc <= seg["t_to"]
        ]
        boalf_active = False
        winning_acc: int | None = None
        so_flag = False
        live_mw = fpn_mw

        if boalf_matches:
            # Highest acceptanceNumber overrides earlier acceptances at target_utc.
            boalf_matches.sort(
                key=lambda s: (s["acceptance_number"], s["t_from"], s["t_to"])
            )
            winner = boalf_matches[-1]
            live_mw = interpolate_segment(
                target_utc,
                winner["t_from"],
                winner["l_from"],
                winner["t_to"],
                winner["l_to"],
            )
            boalf_active = True
            winning_acc = winner["acceptance_number"]
            so_flag = winner["so_flag"]

        if live_mw is None:
            continue
        # If a BMU has an active BOALF with no PN record at target_utc, its FPN is 0 MW.
        if fpn_mw is None:
            fpn_mw = 0.0

        outputs[key] = {
            "bmu_id": key,
            "ngc_bmu_id": ngc_lookup.get(key, ""),
            "fpn_mw": round(fpn_mw, 2),
            "mw": round(live_mw, 2),
            "boalf_active": boalf_active,
            "acceptance_number": winning_acc,
            "so_flag": so_flag,
        }

    return outputs


def extract_latest_fuelinst(raw_payload: Any) -> dict[str, float]:
    """Return latest signed instantaneous MW per fuelType from FUELINST/stream."""
    records = _extract_records(raw_payload)
    # Sort descending by startTime / publishTime so first seen per fuelType is latest.
    records.sort(
        key=lambda r: (
            str(r.get("startTime") or ""),
            str(r.get("publishTime") or ""),
        ),
        reverse=True,
    )
    latest: dict[str, float] = {}
    for rec in records:
        fuel_type = str(rec.get("fuelType") or "").strip().upper()
        gen = _to_float(rec.get("generation"), 2)
        if fuel_type and gen is not None and fuel_type not in latest:
            latest[fuel_type] = gen
    return latest


def build_fuel_mix(
    raw_payload: Any,
    signed_overrides: dict[str, float] | None = None,
    embedded_solar_mw: float | None = None,
    solar_source_label: str = "Solar (PV_Live)",
) -> dict[str, Any]:
    """Normalize Elexon current outturn payload into live.json `fuel_mix` section.

    When `signed_overrides` (from `/datasets/FUELINST/stream`) is provided, true
    signed MW values are applied for interconnectors (`INT*`) and pumped storage
    (`PS`) so exports and pumping preserve negative signs instead of clamping to 0.
    When `embedded_solar_mw` is provided (from Sheffield Solar PV_Live or NESO),
    embedded GB solar PV is folded directly into the domestic generation mix so
    total supply, renewables %, and low-carbon % reflect true GB solar output.
    """
    records = _extract_records(raw_payload)
    if not records:
        raise ValueError("Elexon returned an empty fuel outturn list.")

    signed = signed_overrides or {}
    generation: list[dict[str, Any]] = []
    interconnectors: list[dict[str, Any]] = []
    has_solar = False

    for item in records:
        fuel_type = str(item.get("fuelType") or "").strip().upper()
        if not fuel_type:
            continue
        current_mw = _to_float(item.get("currentUsage"), 2)
        if current_mw is None:
            continue

        label, category = _classify_fuel(fuel_type)
        if fuel_type in signed and category in ("interconnector", "storage"):
            current_mw = signed[fuel_type]
        if fuel_type == "SOLAR":
            has_solar = True
            if embedded_solar_mw is not None and embedded_solar_mw >= 0:
                current_mw = round(float(embedded_solar_mw), 1)
                label = solar_source_label

        entry: dict[str, Any] = {
            "fuel_type": fuel_type,
            "label": label,
            "category": category,
            "mw": current_mw,
            "pct": None,
            "half_hour_mw": _to_float(item.get("halfHourUsage"), 2),
            "twenty_four_hour_mw": _to_float(item.get("twentyFourHourUsage"), 2),
        }
        if "dataset" in item:
            entry["dataset"] = item["dataset"]

        if category == "interconnector":
            interconnectors.append(entry)
        else:
            generation.append(entry)

    if not has_solar and embedded_solar_mw is not None and embedded_solar_mw >= 0:
        generation.append(
            {
                "fuel_type": "SOLAR",
                "label": solar_source_label,
                "category": "renewable",
                "mw": round(float(embedded_solar_mw), 1),
                "pct": None,
                "half_hour_mw": None,
                "twenty_four_hour_mw": None,
                "embedded": True,
            }
        )

    if not generation and not interconnectors:
        raise ValueError("No valid fuel records with currentUsage found in payload.")

    generation.sort(key=lambda row: row["mw"], reverse=True)
    interconnectors.sort(key=lambda row: abs(row["mw"]), reverse=True)

    gross_generation_mw = sum(max(0.0, row["mw"]) for row in generation)
    net_generation_mw = round(sum(row["mw"] for row in generation), 2)
    interconnector_import_mw = round(
        sum(max(0.0, row["mw"]) for row in interconnectors), 2
    )
    interconnector_export_mw = round(
        sum(min(0.0, row["mw"]) for row in interconnectors), 2
    )
    net_interconnector_mw = round(sum(row["mw"] for row in interconnectors), 2)
    total_supply_mw = round(net_generation_mw + net_interconnector_mw, 2)

    renewable_mw = round(
        sum(
            max(0.0, row["mw"])
            for row in generation
            if row["category"] in RENEWABLE_CATEGORIES
        ),
        2,
    )
    low_carbon_mw = round(
        sum(
            max(0.0, row["mw"])
            for row in generation
            if row["category"] in LOW_CARBON_CATEGORIES
        ),
        2,
    )
    fossil_mw = round(
        sum(max(0.0, row["mw"]) for row in generation if row["category"] == "fossil"),
        2,
    )

    gen_denom = gross_generation_mw if gross_generation_mw > 0 else 1.0
    supply_denom = (
        (gross_generation_mw + interconnector_import_mw)
        if (gross_generation_mw + interconnector_import_mw) > 0
        else 1.0
    )

    for row in generation:
        row["pct"] = round((row["mw"] / gen_denom) * 100.0, 2) if row["mw"] > 0 else 0.0
    for row in interconnectors:
        row["pct"] = round((row["mw"] / supply_denom) * 100.0, 2)

    return {
        "summary": {
            "total_supply_mw": total_supply_mw,
            "total_generation_mw": round(gross_generation_mw, 2),
            "net_generation_mw": net_generation_mw,
            "net_interconnector_mw": net_interconnector_mw,
            "interconnector_import_mw": interconnector_import_mw,
            "interconnector_export_mw": interconnector_export_mw,
            "renewable_mw": renewable_mw,
            "renewable_pct": round((renewable_mw / gen_denom) * 100.0, 1),
            "low_carbon_mw": low_carbon_mw,
            "low_carbon_pct": round((low_carbon_mw / gen_denom) * 100.0, 1),
            "fossil_mw": fossil_mw,
            "fossil_pct": round((fossil_mw / gen_denom) * 100.0, 1),
        },
        "generation": generation,
        "interconnectors": interconnectors,
    }


def _is_non_station_bmu(bmu_id: str) -> bool:
    """Return True for interconnectors (I_*), supplier portfolios (2__*), VLPs (V__*), and demand units (*-D)."""
    return (
        bmu_id.startswith("I_")
        or bmu_id.startswith("2__")
        or bmu_id.startswith("V__")
        or bmu_id.endswith("-D")
    )


def process_remit_outages(
    remit_records: list[dict[str, Any]],
    bmu_to_station: dict[str, str],
    now_utc: datetime,
) -> dict[str, list[dict[str, Any]]]:
    """Deduplicate REMIT messages to latest revisionNumber per mRID and map active outages to stations."""
    latest_by_mrid: dict[str, dict[str, Any]] = {}
    for rec in remit_records:
        if not isinstance(rec, dict):
            continue
        mrid = str(rec.get("mrid") or "").strip()
        if not mrid:
            continue
        rev = _to_int(rec.get("revisionNumber")) or 0
        prev = latest_by_mrid.get(mrid)
        if prev is None or rev >= (_to_int(prev.get("revisionNumber")) or 0):
            latest_by_mrid[mrid] = rec

    outages_by_station: dict[str, list[dict[str, Any]]] = {}

    for rec in latest_by_mrid.values():
        status = str(rec.get("eventStatus") or "").strip().lower()
        if status and status != "active":
            continue

        start_dt = _parse_iso_utc(rec.get("eventStartTime"))
        end_dt = _parse_iso_utc(rec.get("eventEndTime"))
        if start_dt is None or end_dt is None:
            continue
        if not (start_dt <= now_utc <= end_dt):
            continue

        unavail_mw = _to_float(rec.get("unavailableCapacity"), 1)
        if unavail_mw is None or unavail_mw <= 0:
            continue

        candidates = [
            str(rec.get(fld) or "").strip().upper()
            for fld in ("affectedUnit", "assetId")
            if str(rec.get(fld) or "").strip()
        ]
        if not candidates:
            continue

        unit_raw = candidates[0]
        st_id = None
        for cand in candidates:
            st_id = (
                bmu_to_station.get(cand)
                or bmu_to_station.get(f"T_{cand}")
                or bmu_to_station.get(f"E_{cand}")
            )
            if st_id:
                unit_raw = cand
                break
        if not st_id:
            continue

        raw_cause = str(rec.get("cause") or "").strip()
        cause_text = (
            REMIT_CAUSE_LABELS.get(raw_cause.upper(), raw_cause)
            or "Capacity unavailability"
        )
        unavail_type = str(rec.get("unavailabilityType") or "Planned").strip()

        outages_by_station.setdefault(st_id, []).append(
            {
                "mrid": str(rec.get("mrid") or ""),
                "unit": unit_raw,
                "unavailable_mw": unavail_mw,
                "normal_mw": _to_float(rec.get("normalCapacity"), 1),
                "available_mw": _to_float(rec.get("availableCapacity"), 1),
                "type": unavail_type,
                "cause": cause_text,
                "start_utc": start_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "end_utc": end_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
            }
        )

    for st_id, items in outages_by_station.items():
        items.sort(key=lambda o: o["unavailable_mw"], reverse=True)
    return outages_by_station


def aggregate_stations(
    static_registry: dict[str, Any],
    bmu_outputs: dict[str, dict[str, Any]],
    outages_by_station: dict[str, list[dict[str, Any]]] | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Map live BMU outputs and active REMIT outages onto pre-baked stations."""
    static_stations: dict[str, dict[str, Any]] = static_registry.get("stations", {})
    bmu_to_station: dict[str, str] = static_registry.get("bmu_to_station", {})
    outages_map = outages_by_station or {}

    station_bmu_rows: dict[str, list[dict[str, Any]]] = {
        st_id: [] for st_id in static_stations
    }
    unmapped_over_20mw: list[dict[str, Any]] = []

    for bmu_id, bmu in bmu_outputs.items():
        st_id = bmu_to_station.get(bmu_id) or bmu_to_station.get(bmu["ngc_bmu_id"])
        if st_id and st_id in station_bmu_rows:
            station_bmu_rows[st_id].append(bmu)
            continue

        peak_mw = max(abs(bmu["mw"]), abs(bmu["fpn_mw"]))
        if peak_mw > UNMAPPED_BMU_THRESHOLD_MW and not _is_non_station_bmu(bmu_id):
            unmapped_over_20mw.append(
                {
                    "bmu_id": bmu_id,
                    "ngc_bmu_id": bmu["ngc_bmu_id"],
                    "mw": bmu["mw"],
                    "fpn_mw": bmu["fpn_mw"],
                }
            )

    unmapped_over_20mw.sort(key=lambda r: abs(r["mw"]), reverse=True)

    stations_out: list[dict[str, Any]] = []
    for st_id, meta in static_stations.items():
        bmus = station_bmu_rows.get(st_id, [])
        bmus.sort(key=lambda b: abs(b["mw"]), reverse=True)

        mw = round(sum(b["mw"] for b in bmus), 1)
        fpn_mw = round(sum(b["fpn_mw"] for b in bmus), 1)

        # Wind curtailment: BOALF negative bid delta where soFlag == True and FPN > 0.
        curtailed_mw = 0.0
        if meta.get("fuel") == "WIND":
            curtailed_mw = round(
                sum(
                    max(0.0, b["fpn_mw"] - max(0.0, b["mw"]))
                    for b in bmus
                    if b["boalf_active"]
                    and b["so_flag"]
                    and b["fpn_mw"] > 0.0
                    and b["mw"] < b["fpn_mw"]
                ),
                1,
            )

        cap = meta.get("capacity_mw")
        cap_factor = (
            round(mw / cap, 3) if isinstance(cap, (int, float)) and cap > 0 else None
        )

        if mw < -0.5:
            status = "charging"
        elif mw > 0.5:
            status = "generating"
        else:
            status = "offline"

        compact_bmus = [
            {
                "bmu_id": b["bmu_id"],
                "mw": round(b["mw"], 1),
                "fpn_mw": round(b["fpn_mw"], 1),
                "boalf_active": b["boalf_active"],
                "acceptance_number": b["acceptance_number"],
                "so_flag": b["so_flag"],
            }
            for b in bmus
        ]

        st_outages = outages_map.get(st_id, [])
        # Aggregate unavailable MW per normalized unit to avoid double-counting overlapping notices.
        unit_max_outage: dict[str, float] = {}
        for o in st_outages:
            u = o["unit"].removeprefix("T_").removeprefix("E_")
            unit_max_outage[u] = max(
                unit_max_outage.get(u, 0.0), float(o["unavailable_mw"])
            )
        outage_mw = round(sum(unit_max_outage.values()), 1)
        outage_type: str | None = None
        outage_reason: str | None = None
        outage_end_utc: str | None = None
        if st_outages:
            outage_type = (
                "Unplanned"
                if any(o["type"].lower().startswith("unplan") for o in st_outages)
                else st_outages[0]["type"]
            )
            outage_reason = st_outages[0]["cause"]
            outage_end_utc = max(o["end_utc"] for o in st_outages)

        station_entry: dict[str, Any] = {
            "id": st_id,
            "name": meta["name"],
            "fuel": meta["fuel"],
            "lat": meta["lat"],
            "lon": meta["lon"],
            "dno_region_id": meta.get("dno_region_id"),
            "capacity_mw": cap,
            "mw": mw,
            "fpn_mw": fpn_mw,
            "curtailed_mw": curtailed_mw,
            "capacity_factor": cap_factor,
            "status": status,
            "outage_mw": outage_mw,
            "outage_type": outage_type,
            "outage_reason": outage_reason,
            "outage_end_utc": outage_end_utc,
            "bmus": compact_bmus,
        }
        if st_outages:
            station_entry["outages"] = st_outages

        stations_out.append(station_entry)

    stations_out.sort(
        key=lambda s: (
            abs(s["mw"]),
            s["outage_mw"],
            s["capacity_mw"] or 0.0,
            s["name"],
        ),
        reverse=True,
    )
    return stations_out, unmapped_over_20mw


def fetch_balancing_feeds(
    settlement_date: str, settlement_period: int
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, str]]:
    """Fetch PN and BOALF (current + previous SP for spanning acceptances)."""
    prev_date, prev_period = previous_settlement_period(
        settlement_date, settlement_period
    )

    pn_url = f"{ELEXON_BASE}/balancing/physical/all?" + urllib.parse.urlencode(
        {
            "dataset": "PN",
            "settlementDate": settlement_date,
            "settlementPeriod": settlement_period,
        }
    )
    boalf_curr_url = (
        f"{ELEXON_BASE}/balancing/acceptances/all?"
        + urllib.parse.urlencode(
            {
                "settlementDate": settlement_date,
                "settlementPeriod": settlement_period,
            }
        )
    )
    boalf_prev_url = (
        f"{ELEXON_BASE}/balancing/acceptances/all?"
        + urllib.parse.urlencode(
            {
                "settlementDate": prev_date,
                "settlementPeriod": prev_period,
            }
        )
    )

    status: dict[str, str] = {}
    pn_records: list[dict[str, Any]] = []
    boalf_records: list[dict[str, Any]] = []

    with ThreadPoolExecutor(max_workers=3) as pool:
        fut_pn = pool.submit(fetch_json, pn_url)
        fut_boalf_curr = pool.submit(fetch_json, boalf_curr_url)
        fut_boalf_prev = pool.submit(fetch_json, boalf_prev_url)

        try:
            pn_records = _extract_records(fut_pn.result())
            status["elexon_pn"] = "ok"
        except Exception as exc:
            status["elexon_pn"] = f"error: {exc}"
            print(f"Warning: PN fetch failed: {exc}", file=sys.stderr)

        seen_boalf: set[tuple[Any, ...]] = set()
        boalf_errors: list[str] = []
        for label, fut in (("current", fut_boalf_curr), ("prev", fut_boalf_prev)):
            try:
                for rec in _extract_records(fut.result()):
                    dedup_key = (
                        rec.get("bmUnit"),
                        rec.get("nationalGridBmUnit"),
                        rec.get("acceptanceNumber"),
                        rec.get("timeFrom"),
                        rec.get("timeTo"),
                        rec.get("levelFrom"),
                        rec.get("levelTo"),
                    )
                    if dedup_key not in seen_boalf:
                        seen_boalf.add(dedup_key)
                        boalf_records.append(rec)
            except Exception as exc:
                boalf_errors.append(f"{label}: {exc}")
                print(f"Warning: BOALF ({label}) fetch failed: {exc}", file=sys.stderr)

        if not boalf_errors:
            status["elexon_boalf"] = "ok"
        elif len(boalf_errors) >= 2:
            status["elexon_boalf"] = f"error: {'; '.join(boalf_errors)}"
        else:
            status["elexon_boalf"] = f"partial ({'; '.join(boalf_errors)})"

    return pn_records, boalf_records, status


def write_snapshot(snapshot: dict[str, Any], output_path: Path) -> None:
    """Write snapshot JSON atomically to disk."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = output_path.with_suffix(output_path.suffix + ".tmp")
    tmp_path.write_text(
        json.dumps(snapshot, indent=2, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    tmp_path.replace(output_path)


def fetch_signed_fuelinst(now_utc: datetime) -> tuple[dict[str, float], str]:
    """Fetch trailing 20-minute FUELINST/stream for signed interconnector & PS flows."""
    frm = (now_utc - timedelta(minutes=20)).strftime("%Y-%m-%dT%H:%M:%SZ")
    to = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    url = f"{ELEXON_BASE}/datasets/FUELINST/stream?" + urllib.parse.urlencode(
        {"publishDateTimeFrom": frm, "publishDateTimeTo": to}
    )
    try:
        raw = fetch_json(url)
        return extract_latest_fuelinst(raw), "ok"
    except Exception as exc:
        print(
            f"Warning: FUELINST/stream fetch failed ({exc}); using outturn/current only.",
            file=sys.stderr,
        )
        return {}, f"error: {exc}"


def fetch_remit_stream(now_utc: datetime) -> tuple[list[dict[str, Any]], str]:
    """Fetch trailing 14-day Elexon REMIT stream to capture active outages."""
    frm = (now_utc - timedelta(days=14)).strftime("%Y-%m-%dT%H:%M:%SZ")
    to = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    url = f"{ELEXON_BASE}/datasets/REMIT/stream?" + urllib.parse.urlencode(
        {"publishDateTimeFrom": frm, "publishDateTimeTo": to}
    )
    try:
        raw = fetch_json(url)
        return _extract_records(raw), "ok"
    except Exception as exc:
        print(f"Warning: REMIT stream fetch failed ({exc}).", file=sys.stderr)
        return [], f"error: {exc}"


def fetch_neso_boundaries(
    settlement_date: str, settlement_period: int
) -> tuple[dict[str, dict[str, Any]], str]:
    """Fetch NESO day-ahead thermal constraint boundary flows & limits (B6, B4, B7a, EC5)."""
    sp_start_utc, _ = settlement_period_window(settlement_date, settlement_period)
    local_dt = sp_start_utc.astimezone(LONDON_TZ)
    local_ts = local_dt.strftime("%Y-%m-%dT%H:%M:%S")
    is_autumn_fold = bool(getattr(local_dt, "fold", 0))
    groups_sql = ", ".join(f"'{g}'" for g in NESO_BOUNDARY_GROUPS)
    sql = (
        f'SELECT "_id", "Constraint Group", "Date_ Time GMT_BST", "Limit_MW", "Flow_MW" '
        f'FROM "{NESO_CONSTRAINTS_RESOURCE_ID}" '
        f"WHERE \"Date_ Time GMT_BST\" = '{local_ts}' "
        f'AND "Constraint Group" IN ({groups_sql}) '
        f'ORDER BY "_id" ASC'
    )
    url = f"{NESO_CKAN_BASE}/datastore_search_sql?" + urllib.parse.urlencode(
        {"sql": sql}
    )

    try:
        raw = fetch_json(url)
        records = raw.get("result", {}).get("records", [])
        # On 50-SP autumn DST fallback days, 01:00/01:30 appear twice (fold=0 BST first, fold=1 GMT second).
        picked_by_grp: dict[str, dict[str, Any]] = {}
        for rec in records:
            grp = str(rec.get("Constraint Group") or "").strip()
            if grp not in NESO_BOUNDARY_GROUPS:
                continue
            if is_autumn_fold or grp not in picked_by_grp:
                picked_by_grp[grp] = rec
        out: dict[str, dict[str, Any]] = {}
        for grp, rec in picked_by_grp.items():
            meta = NESO_BOUNDARY_GROUPS.get(grp)
            if not meta:
                continue
            flow_mw = _to_float(rec.get("Flow_MW"), 1)
            limit_mw = _to_float(rec.get("Limit_MW"), 1)
            raw_util_pct = (
                round((abs(flow_mw) / limit_mw) * 100.0, 1)
                if flow_mw is not None and limit_mw and limit_mw > 0
                else None
            )
            over_limit_mw = (
                round(max(0.0, abs(flow_mw) - limit_mw), 1)
                if flow_mw is not None and limit_mw and limit_mw > 0
                else 0.0
            )
            is_over_limit = over_limit_mw > 0.5
            out[meta["id"]] = {
                "id": meta["id"],
                "tier": meta.get("tier", "secondary"),
                "constraint_group": grp,
                "name": meta["name"],
                "flow_mw": flow_mw,
                "limit_mw": limit_mw,
                "utilization_pct": min(100.0, raw_util_pct)
                if raw_util_pct is not None
                else None,
                "forecast_pct": raw_util_pct,
                "over_limit_mw": over_limit_mw,
                "is_over_limit": is_over_limit,
                "constrained": bool(
                    is_over_limit or (raw_util_pct is not None and raw_util_pct >= 90.0)
                ),
                "timestamp_local": str(rec.get("Date_ Time GMT_BST") or local_ts),
            }
        return out, "ok" if out else "empty"
    except Exception as exc:
        print(
            f"Warning: NESO constraint boundaries fetch failed ({exc}).",
            file=sys.stderr,
        )
        return {}, f"error: {exc}"


def fetch_neso_embedded(
    settlement_date: str, settlement_period: int
) -> tuple[dict[str, Any], str]:
    """Fetch NESO Embedded Solar & Embedded Wind forecast for the current settlement period."""
    sql = (
        f'SELECT * FROM "{NESO_EMBEDDED_RESOURCE_ID}" '
        f"WHERE \"SETTLEMENT_DATE\" >= '{settlement_date}' "
        f'ORDER BY "SETTLEMENT_DATE" ASC, "SETTLEMENT_PERIOD" ASC LIMIT 96'
    )
    sql_url = f"{NESO_CKAN_BASE}/datastore_search_sql?" + urllib.parse.urlencode(
        {"sql": sql}
    )
    fallback_url = f"{NESO_CKAN_BASE}/datastore_search?" + urllib.parse.urlencode(
        {"resource_id": NESO_EMBEDDED_RESOURCE_ID, "limit": 96}
    )
    try:
        try:
            raw = fetch_json(sql_url)
            records = raw.get("result", {}).get("records", [])
        except Exception:
            records = []
        if not records:
            raw = fetch_json(fallback_url)
            records = raw.get("result", {}).get("records", [])
        match = None
        for rec in records:
            rec_date = str(rec.get("SETTLEMENT_DATE") or "")[:10]
            rec_sp = _to_int(rec.get("SETTLEMENT_PERIOD"))
            if rec_date == settlement_date and rec_sp == settlement_period:
                match = rec
                break
        if match is None and records:
            # Pick the nearest record to (settlement_date, settlement_period) instead of blind records[0].
            valid_recs = [
                (
                    (
                        str(r.get("SETTLEMENT_DATE") or "")[:10],
                        _to_int(r.get("SETTLEMENT_PERIOD")) or 0,
                    ),
                    r,
                )
                for r in records
                if str(r.get("SETTLEMENT_DATE") or "")[:10]
            ]
            if valid_recs:
                target_key = (settlement_date, settlement_period)
                prior = [
                    r
                    for k, r in sorted(valid_recs, key=lambda x: x[0])
                    if k <= target_key
                ]
                match = (
                    prior[-1] if prior else sorted(valid_recs, key=lambda x: x[0])[0][1]
                )
        if not match:
            return {}, "empty"
        return {
            "embedded_wind_mw": _to_float(match.get("EMBEDDED_WIND_FORECAST"), 1),
            "embedded_wind_capacity_mw": _to_float(
                match.get("EMBEDDED_WIND_CAPACITY"), 1
            ),
            "embedded_solar_mw": _to_float(match.get("EMBEDDED_SOLAR_FORECAST"), 1),
            "embedded_solar_capacity_mw": _to_float(
                match.get("EMBEDDED_SOLAR_CAPACITY"), 1
            ),
            "settlement_date": str(match.get("SETTLEMENT_DATE") or "")[:10],
            "settlement_period": _to_int(match.get("SETTLEMENT_PERIOD")),
        }, "ok"
    except Exception as exc:
        print(
            f"Warning: NESO embedded solar/wind fetch failed ({exc}).", file=sys.stderr
        )
        return {}, f"error: {exc}"


def downsample_frequency_trace(
    records: list[dict[str, Any]], max_points: int = 60
) -> tuple[float | None, str | None, list[dict[str, Any]]]:
    """Return latest Hz, timestamp, and ~1-minute downsampled 60m trace for sparkline."""
    parsed: list[tuple[datetime, float]] = []
    for rec in records:
        dt = _parse_iso_utc(rec.get("measurementTime"))
        hz = _to_float(rec.get("frequency"), 3)
        if dt is not None and hz is not None:
            parsed.append((dt, hz))

    if not parsed:
        return None, None, []

    parsed.sort(key=lambda pair: pair[0])
    latest_dt, latest_hz = parsed[-1]

    # Bucket by minute (keeping last reading per minute) so ~250 15s samples become ~60 smooth points.
    by_minute: dict[str, tuple[datetime, float]] = {}
    for dt, hz in parsed:
        key = dt.strftime("%Y-%m-%dT%H:%M")
        by_minute[key] = (dt, hz)

    ordered = [by_minute[k] for k in sorted(by_minute)]
    if len(ordered) > max_points:
        ordered = ordered[-max_points:]

    trace = [{"t": dt.strftime("%H:%M"), "hz": hz} for dt, hz in ordered]
    return latest_hz, latest_dt.strftime("%Y-%m-%dT%H:%M:%SZ"), trace


def classify_neso_warnings(
    records: list[dict[str, Any]], now_utc: datetime
) -> dict[str, Any]:
    """Classify Elexon/NESO system warnings into 3-step margin severity (0=Normal .. 3=Critical)."""
    cutoff = now_utc - timedelta(hours=24)
    active_margin_warnings: list[dict[str, Any]] = []
    info_notices: list[dict[str, Any]] = []
    highest_step = 0

    for rec in records:
        if not isinstance(rec, dict):
            continue
        pub_dt = _parse_iso_utc(rec.get("publishTime"))
        if pub_dt is not None and pub_dt < cutoff:
            continue

        w_type = str(rec.get("warningType") or "").strip()
        w_text = str(rec.get("warningText") or "").strip()
        haystack = f"{w_type} {w_text}".upper()

        is_cancellation = any(
            kw in haystack
            for kw in (
                "CANCEL",
                "WITHDRAWN",
                "WITHDRAW",
                "NO LONGER IN FORCE",
                "TEST MESSAGE",
                "TEST WARNING",
            )
        )
        step = 0
        if not is_cancellation:
            if "DEMAND CONTROL IMMINENT" in haystack or "DCI" in w_type.upper():
                step = 3
            elif (
                "HIGH RISK OF DEMAND REDUCTION" in haystack or "HRDR" in w_type.upper()
            ):
                step = 2
            elif any(
                kw in haystack
                for kw in (
                    "ELECTRICITY MARGIN NOTICE",
                    "CAPACITY MARKET NOTICE",
                    "INADEQUATE SYSTEM MARGIN",
                    "MARGIN NOTICE",
                    "SYSTEM WARNING",
                )
            ):
                step = 1

        entry = {
            "step": step,
            "type": w_type or "NOTICE",
            "publish_utc": pub_dt.strftime("%Y-%m-%dT%H:%M:%SZ") if pub_dt else None,
            "summary": " ".join(w_text.split())[:220],
        }
        if step > 0:
            highest_step = max(highest_step, step)
            active_margin_warnings.append(entry)
        else:
            info_notices.append(entry)

    active_margin_warnings.sort(
        key=lambda w: (w["step"], w.get("publish_utc") or ""), reverse=True
    )

    step_labels = {
        0: "Normal",
        1: "Step 1 — Margin Notice",
        2: "Step 2 — High Risk Demand Reduction",
        3: "Step 3 — Demand Control Imminent",
    }

    return {
        "level": highest_step,
        "label": step_labels[highest_step],
        "active_warnings": active_margin_warnings[:5],
        "info_notice_count": len(info_notices),
    }


def fetch_frequency(now_utc: datetime) -> tuple[dict[str, Any], str]:
    frm = (now_utc - timedelta(minutes=65)).strftime("%Y-%m-%dT%H:%M:%SZ")
    to = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    url = f"{ELEXON_BASE}/system/frequency?" + urllib.parse.urlencode(
        {"from": frm, "to": to}
    )
    try:
        raw = fetch_json(url)
        hz, ts, trace = downsample_frequency_trace(_extract_records(raw))
        return {
            "frequency_hz": hz,
            "frequency_utc": ts,
            "frequency_trace": trace,
        }, "ok" if hz is not None else "empty"
    except Exception as exc:
        print(f"Warning: frequency fetch failed ({exc}).", file=sys.stderr)
        return {}, f"error: {exc}"


def fetch_derated_margin(
    now_utc: datetime, settlement_date: str, settlement_period: int
) -> tuple[dict[str, Any], str]:
    frm = (now_utc - timedelta(hours=6)).strftime("%Y-%m-%dT%H:%M:%SZ")
    to = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
    url = f"{ELEXON_BASE}/datasets/LOLPDRM?" + urllib.parse.urlencode(
        {"publishDateTimeFrom": frm, "publishDateTimeTo": to}
    )
    try:
        rows = _extract_records(fetch_json(url))
        # Prefer the freshest published forecast for the current or nearest upcoming SP.
        candidates: list[tuple[tuple[str, int], str, dict[str, Any]]] = []
        for rec in rows:
            sd = str(rec.get("settlementDate") or "")[:10]
            sp = _to_int(rec.get("settlementPeriod"))
            drm = _to_float(rec.get("deratedMargin"), 1)
            if not sd or sp is None or drm is None:
                continue
            if (sd, sp) >= (settlement_date, settlement_period):
                candidates.append(((sd, sp), str(rec.get("publishTime") or ""), rec))

        chosen = None
        if candidates:
            # Earliest target SP >= now, and for that SP the latest publishTime.
            min_sp = min(c[0] for c in candidates)
            same_sp = [c for c in candidates if c[0] == min_sp]
            same_sp.sort(key=lambda c: c[1])
            chosen = same_sp[-1][2]
        elif rows:
            non_null = [
                r for r in rows if _to_float(r.get("deratedMargin"), 1) is not None
            ]
            if non_null:
                non_null.sort(key=lambda r: str(r.get("publishTime") or ""))
                chosen = non_null[-1]

        if not chosen:
            return {}, "empty"
        return {
            "derated_margin_mw": _to_float(chosen.get("deratedMargin"), 0),
            "lolp": _to_float(chosen.get("lossOfLoadProbability"), 5),
            "margin_settlement_period": _to_int(chosen.get("settlementPeriod")),
        }, "ok"
    except Exception as exc:
        print(f"Warning: LOLPDRM fetch failed ({exc}).", file=sys.stderr)
        return {}, f"error: {exc}"


def fetch_system_warnings(now_utc: datetime) -> tuple[dict[str, Any], str]:
    url = f"{ELEXON_BASE}/system/warnings"
    try:
        rows = _extract_records(fetch_json(url))
        return {"warnings": classify_neso_warnings(rows, now_utc)}, "ok"
    except Exception as exc:
        print(f"Warning: system warnings fetch failed ({exc}).", file=sys.stderr)
        return {}, f"error: {exc}"


def fetch_imbalance_price(settlement_date: str) -> tuple[dict[str, Any], str]:
    url = f"{ELEXON_BASE}/balancing/settlement/system-prices/{settlement_date}"
    try:
        rows = _extract_records(fetch_json(url))
        valid = [
            r
            for r in rows
            if _to_float(r.get("systemSellPrice")) is not None
            and _to_int(r.get("settlementPeriod")) is not None
        ]
        if not valid:
            # Early in SP 1 before today's first price publishes, fall back to yesterday.
            prev_day = (
                datetime.fromisoformat(settlement_date) - timedelta(days=1)
            ).strftime("%Y-%m-%d")
            rows = _extract_records(
                fetch_json(
                    f"{ELEXON_BASE}/balancing/settlement/system-prices/{prev_day}"
                )
            )
            valid = [
                r
                for r in rows
                if _to_float(r.get("systemSellPrice")) is not None
                and _to_int(r.get("settlementPeriod")) is not None
            ]
        if not valid:
            return {}, "empty"
        valid.sort(key=lambda r: int(r["settlementPeriod"]))
        latest = valid[-1]
        niv_mwh = _to_float(latest.get("netImbalanceVolume"))
        return {
            "imbalance_price_gbp_mwh": _to_float(latest.get("systemSellPrice"), 2),
            "net_imbalance_volume_mw": round(niv_mwh * 2.0, 1)
            if niv_mwh is not None
            else None,
            "imbalance_settlement_period": _to_int(latest.get("settlementPeriod")),
            "imbalance_settlement_date": str(
                latest.get("settlementDate") or settlement_date
            )[:10],
        }, "ok"
    except Exception as exc:
        print(f"Warning: system prices fetch failed ({exc}).", file=sys.stderr)
        return {}, f"error: {exc}"


def fetch_dno_carbon() -> tuple[dict[str, dict[str, Any]], dict[str, Any], str]:
    """Fetch 14 GB DNO regional carbon intensity readings + national intensity."""
    try:
        raw = fetch_json(CARBON_REGIONAL_URL)
        blocks = raw.get("data") if isinstance(raw, dict) else []
        if not blocks or not isinstance(blocks[0], dict):
            return {}, {}, "empty"

        regions = blocks[0].get("regions") or []
        dno_carbon: dict[str, dict[str, Any]] = {}
        national: dict[str, Any] = {}

        for reg in regions:
            rid = _to_int(reg.get("regionid"))
            if rid is None:
                continue
            intensity = reg.get("intensity") or {}
            forecast = _to_int(intensity.get("forecast"))
            index = str(intensity.get("index") or "")

            if rid == 18:
                national = {
                    "national_carbon_gco2_kwh": forecast,
                    "national_carbon_index": index,
                }
                continue
            if not (1 <= rid <= 14):
                continue

            gen_mix = reg.get("generationmix") or []
            top_fuels = sorted(
                (
                    {
                        "fuel": str(m.get("fuel") or ""),
                        "perc": _to_float(m.get("perc"), 1) or 0.0,
                    }
                    for m in gen_mix
                    if isinstance(m, dict)
                ),
                key=lambda x: x["perc"],
                reverse=True,
            )[:4]

            dno_carbon[str(rid)] = {
                "region_id": rid,
                "shortname": str(reg.get("shortname") or ""),
                "dnoregion": str(reg.get("dnoregion") or ""),
                "forecast": forecast,
                "index": index,
                "top_fuels": top_fuels,
            }

        return dno_carbon, national, "ok" if dno_carbon else "empty"
    except Exception as exc:
        print(
            f"Warning: regional carbon intensity fetch failed ({exc}).", file=sys.stderr
        )
        return {}, {}, f"error: {exc}"


def fetch_pvlive_solar(
    now_utc: datetime,
) -> tuple[float | None, float | None, dict[str, float], dict[str, float], str]:
    """Fetch live GB national + 14-DNO embedded solar PV from Sheffield Solar PV_Live v4 (keyless).

    Returns `(national_mw, capacity_mwp, solar_24h_by_iso, dno_solar_by_rid, status)`.
    """
    start_24h = (now_utc - timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ")
    start_2h = (now_utc - timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
    end_now = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")

    nat_url = (
        f"{PVLIVE_BASE}/gsp/0?start={urllib.parse.quote(start_24h)}"
        f"&end={urllib.parse.quote(end_now)}&extra_fields=capacity_mwp"
    )
    national_mw: float | None = None
    capacity_mwp: float | None = None
    solar_24h: dict[str, float] = {}
    dno_solar: dict[str, float] = {}

    try:
        payload = fetch_json(nat_url)
        rows = payload.get("data") if isinstance(payload, dict) else []
        latest_dt: datetime | None = None
        for row in rows or []:
            if not isinstance(row, list) or len(row) < 3:
                continue
            ts = str(row[1] or "").strip()
            dt = _parse_iso_utc(ts)
            gen = _to_float(row[2], 1)
            cap = _to_float(row[3], 1) if len(row) > 3 else None
            if dt is not None and gen is not None:
                # PV_Live timestamps mark the END of a 30-min SP; align to SP start (-30 min)
                # so solar_24h matches Elexon INDO / FUELHH startTime keys.
                sp_start_key = (dt - timedelta(minutes=30)).strftime(
                    "%Y-%m-%dT%H:%M:%SZ"
                )
                solar_24h[sp_start_key] = max(0.0, gen)
                if latest_dt is None or dt > latest_dt:
                    latest_dt = dt
                    national_mw = max(0.0, gen)
                    capacity_mwp = cap
    except Exception as exc:
        print(f"Warning: PV_Live national solar fetch failed ({exc}).", file=sys.stderr)
        return None, None, {}, {}, f"error: {exc}"

    def _fetch_pes(pes_id: int) -> tuple[int, float | None]:
        url = (
            f"{PVLIVE_BASE}/pes/{pes_id}?start={urllib.parse.quote(start_2h)}"
            f"&end={urllib.parse.quote(end_now)}"
        )
        try:
            res = fetch_json(url)
            rows = res.get("data") if isinstance(res, dict) else []
            best_dt: datetime | None = None
            best_val: float | None = None
            for row in rows or []:
                if isinstance(row, list) and len(row) >= 3:
                    dt = _parse_iso_utc(row[1])
                    val = _to_float(row[2], 1)
                    if dt is not None and val is not None:
                        if best_dt is None or dt > best_dt:
                            best_dt = dt
                            best_val = max(0.0, val)
            if best_val is not None:
                return pes_id, best_val
        except Exception:
            pass
        return pes_id, None

    with ThreadPoolExecutor(max_workers=7) as pes_pool:
        for pes_id, val in pes_pool.map(_fetch_pes, PVLIVE_PES_TO_REGION_ID.keys()):
            if val is not None:
                rid = PVLIVE_PES_TO_REGION_ID[pes_id]
                dno_solar[str(rid)] = val

    return (
        national_mw,
        capacity_mwp,
        solar_24h,
        dno_solar,
        "ok" if national_mw is not None else "empty",
    )


def fetch_24h_demand_and_fuelhh(
    now_utc: datetime,
) -> tuple[dict[str, dict[str, float]], dict[str, dict[str, float]], float | None, str]:
    """Fetch trailing 24h half-hourly GB demand (`INDO`/`ITSDO`) and generation (`FUELHH`)
    from Elexon BMRS so the 24h daily demand & generation graph is populated immediately.
    """
    london_now = now_utc.astimezone(LONDON_TZ)
    date_from = (london_now - timedelta(days=1)).strftime("%Y-%m-%d")
    date_to = london_now.strftime("%Y-%m-%d")
    t0 = (now_utc - timedelta(hours=24)).strftime("%Y-%m-%dT%H:%M:%SZ")
    t1 = now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")

    demand_url = (
        f"{ELEXON_BASE}/demand/outturn?"
        f"settlementDateFrom={date_from}&settlementDateTo={date_to}"
    )
    fuelhh_url = (
        f"{ELEXON_BASE}/datasets/FUELHH/stream?"
        f"publishDateTimeFrom={urllib.parse.quote(t0)}"
        f"&publishDateTimeTo={urllib.parse.quote(t1)}"
    )

    demand_24h: dict[str, dict[str, float]] = {}
    fuelhh_24h: dict[str, dict[str, float]] = {}
    latest_indo_mw: float | None = None
    latest_indo_dt: datetime | None = None
    cutoff = now_utc - timedelta(hours=HISTORY_WINDOW_HOURS)

    try:
        dem_payload = fetch_json(demand_url)
        for rec in _extract_records(dem_payload):
            ts = str(rec.get("startTime") or "").strip()
            dt = _parse_iso_utc(ts)
            if dt is None or dt < cutoff:
                continue
            indo = _to_float(rec.get("initialDemandOutturn"), 1)
            itsdo = _to_float(rec.get("initialTransmissionSystemDemandOutturn"), 1)
            if indo is None:
                continue
            iso_key = dt.strftime("%Y-%m-%dT%H:%M:%SZ")
            demand_24h[iso_key] = {
                "indo_mw": indo,
                "itsdo_mw": itsdo if itsdo is not None else indo,
                "sp": _to_int(rec.get("settlementPeriod")) or 0,
            }
            if latest_indo_dt is None or dt > latest_indo_dt:
                latest_indo_dt = dt
                latest_indo_mw = indo
    except Exception as exc:
        print(
            f"Warning: 24h Elexon demand/outturn fetch failed ({exc}).", file=sys.stderr
        )
        return {}, {}, None, f"error: {exc}"

    try:
        fh_payload = fetch_json(fuelhh_url)
        # Deduplicate revised (iso_key, fuelType) records by keeping the latest publishTime.
        latest_fh: dict[tuple[str, str], tuple[str, float]] = {}
        for rec in _extract_records(fh_payload):
            ts = str(rec.get("startTime") or "").strip()
            dt = _parse_iso_utc(ts)
            if dt is None or dt < cutoff:
                continue
            ft = str(rec.get("fuelType") or "").strip().upper()
            mw = _to_float(rec.get("generation"), 1)
            if not ft or mw is None:
                continue
            iso_key = dt.strftime("%Y-%m-%dT%H:%M:%SZ")
            pub = str(rec.get("publishTime") or "")
            prev_rec = latest_fh.get((iso_key, ft))
            if prev_rec is None or pub >= prev_rec[0]:
                latest_fh[(iso_key, ft)] = (pub, mw)
        fuel_counts: dict[str, int] = {}
        raw_buckets: dict[str, dict[str, float]] = {}
        for (iso_key, ft), (_, mw) in latest_fh.items():
            fuel_counts[iso_key] = fuel_counts.get(iso_key, 0) + 1
            bucket = raw_buckets.setdefault(iso_key, {"supply_mw": 0.0, "wind_mw": 0.0})
            bucket["supply_mw"] = round(bucket["supply_mw"] + mw, 1)
            if ft == "WIND":
                bucket["wind_mw"] = round(bucket["wind_mw"] + max(0.0, mw), 1)
        for iso_key, bucket in raw_buckets.items():
            if fuel_counts.get(iso_key, 0) >= 2:
                fuelhh_24h[iso_key] = bucket
    except Exception as exc:
        print(f"Warning: 24h Elexon FUELHH fetch failed ({exc}).", file=sys.stderr)

    return demand_24h, fuelhh_24h, latest_indo_mw, "ok" if demand_24h else "empty"


def load_published_json(
    pages_base_url: str | None, relative_path: str, local_path: Path
) -> dict[str, Any] | None:
    """Load previously published JSON from GitHub Pages (or local disk) for resilient fallback."""
    if pages_base_url:
        base = pages_base_url.rstrip("/")
        url = f"{base}/{relative_path.lstrip('/')}"
        try:
            req = urllib.request.Request(
                url,
                headers={
                    "Accept": "application/json",
                    "User-Agent": "gb-electricity-grid-map/0.6 (+https://github.com)",
                },
            )
            with urllib.request.urlopen(req, timeout=15) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                if isinstance(data, dict):
                    return data
        except Exception as exc:
            print(
                f"Info: Could not fetch published fallback {url} ({exc}); checking local copy.",
                file=sys.stderr,
            )

    if local_path.exists():
        try:
            data = json.loads(local_path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return None


def apply_section_fallback(
    live_value: Any,
    status: str,
    prev_snapshot: dict[str, Any] | None,
    section_path: tuple[str, ...],
    empty_check: Any = None,
) -> tuple[Any, str, bool]:
    """Return live_value when healthy, else fall back to prev_snapshot[section_path]."""
    is_missing = empty_check(live_value) if callable(empty_check) else (not live_value)
    if status == "ok" and not is_missing:
        return live_value, status, False

    if prev_snapshot:
        cursor: Any = prev_snapshot
        for key in section_path:
            if isinstance(cursor, dict) and key in cursor:
                cursor = cursor[key]
            else:
                cursor = None
                break
        prev_valid = (
            (not empty_check(cursor)) if callable(empty_check) else bool(cursor)
        )
        if prev_valid:
            return cursor, f"fallback ({status})", True

    return live_value, status, False


def build_history_point(snapshot: dict[str, Any]) -> dict[str, Any]:
    """Extract a compact time-series point from a live.json snapshot for rolling 24h history."""
    fm = snapshot.get("fuel_mix") or {}
    summary = fm.get("summary") or {}
    gen_by_type = {
        r.get("fuel_type"): r.get("mw", 0.0)
        for r in (fm.get("generation") or [])
        if isinstance(r, dict)
    }
    sys_data = snapshot.get("system") or {}
    b6 = (snapshot.get("boundaries") or {}).get("B6") or {}
    st_sum = (snapshot.get("meta") or {}).get("station_summary") or {}

    return {
        "t": snapshot.get("updated_utc"),
        "sp": snapshot.get("settlement_period"),
        "demand_mw": sys_data.get("gb_demand_mw"),
        "tx_demand_mw": sys_data.get("indo_demand_mw"),
        "supply_mw": summary.get("total_supply_mw"),
        "gen_mw": summary.get("total_generation_mw"),
        "net_ic_mw": summary.get("net_interconnector_mw"),
        "wind_mw": gen_by_type.get("WIND", 0.0),
        "solar_mw": gen_by_type.get("SOLAR", sys_data.get("embedded_solar_mw") or 0.0),
        "gas_mw": round(
            float(gen_by_type.get("CCGT", 0.0) or 0.0)
            + float(gen_by_type.get("OCGT", 0.0) or 0.0),
            1,
        ),
        "nuclear_mw": gen_by_type.get("NUCLEAR", 0.0),
        "biomass_mw": gen_by_type.get("BIOMASS", 0.0),
        "renewable_pct": summary.get("renewable_pct"),
        "low_carbon_pct": summary.get("low_carbon_pct"),
        "curtailed_mw": st_sum.get("curtailed_wind_mw", 0.0),
        "hz": sys_data.get("frequency_hz"),
        "price": sys_data.get("imbalance_price_gbp_mwh"),
        "carbon": sys_data.get("national_carbon_gco2_kwh"),
        "b6_mw": b6.get("flow_mw"),
        "b6_limit": b6.get("limit_mw"),
    }


def update_rolling_history(
    prev_history: dict[str, Any] | None,
    snapshot: dict[str, Any],
    now_utc: datetime,
    demand_24h: dict[str, dict[str, float]] | None = None,
    fuelhh_24h: dict[str, dict[str, float]] | None = None,
    solar_24h: dict[str, float] | None = None,
) -> dict[str, Any]:
    """Append the latest snapshot to rolling 24h history, optionally backfilling
    trailing 24h half-hourly GB demand (`INDO` + solar), supply, wind, and solar
    so the daily demand graph is populated immediately on first deployment.
    """
    cutoff = now_utc - timedelta(hours=HISTORY_WINDOW_HOURS)
    existing_points = (
        prev_history.get("points", [])
        if isinstance(prev_history, dict)
        and isinstance(prev_history.get("points"), list)
        else []
    )

    by_ts: dict[datetime, dict[str, Any]] = {}

    # 1. Seed with backfilled 24h half-hourly demand + FUELHH + PV_Live solar points.
    if demand_24h or fuelhh_24h or solar_24h:
        all_keys = sorted(
            set((demand_24h or {}).keys())
            | set((fuelhh_24h or {}).keys())
            | set((solar_24h or {}).keys())
        )
        for iso_key in all_keys:
            dt = _parse_iso_utc(iso_key)
            if dt is None or dt < cutoff:
                continue
            d_row = (demand_24h or {}).get(iso_key) or {}
            f_row = (fuelhh_24h or {}).get(iso_key) or {}
            sol_mw = (solar_24h or {}).get(iso_key)
            indo_mw = d_row.get("indo_mw")
            tx_sup = f_row.get("supply_mw")
            sol_val = round(float(sol_mw), 1) if sol_mw is not None else 0.0
            if indo_mw is None and tx_sup is None:
                continue
            true_dem = round(indo_mw + sol_val, 1) if indo_mw is not None else None
            true_sup = round(tx_sup + sol_val, 1) if tx_sup is not None else true_dem
            by_ts[dt] = {
                "t": iso_key,
                "sp": d_row.get("sp") or None,
                "demand_mw": true_dem,
                "tx_demand_mw": indo_mw,
                "supply_mw": true_sup,
                "wind_mw": f_row.get("wind_mw", 0.0),
                "solar_mw": sol_val,
                "backfilled": True,
            }

    # 2. Overlay any higher-resolution rolling snapshots (merging demand/solar if missing).
    for pt in existing_points:
        if not isinstance(pt, dict):
            continue
        dt = _parse_iso_utc(pt.get("t"))
        if dt is None or dt < cutoff:
            continue
        if pt.get("backfilled") and dt in by_ts:
            continue
        existing = by_ts.get(dt)
        if existing:
            merged = dict(existing)
            merged.update({k: v for k, v in pt.items() if v is not None})
            merged.pop("backfilled", None)
            by_ts[dt] = merged
        else:
            by_ts[dt] = pt

    kept = sorted(by_ts.items(), key=lambda pair: pair[0])

    # Deduplicate any points closer than HISTORY_MIN_GAP_SECONDS (preferring live snapshot).
    deduped: list[tuple[datetime, dict[str, Any]]] = []
    for dt, pt in kept:
        if deduped and (dt - deduped[-1][0]).total_seconds() < HISTORY_MIN_GAP_SECONDS:
            if deduped[-1][1].get("backfilled") and not pt.get("backfilled"):
                merged = dict(deduped[-1][1])
                merged.update({k: v for k, v in pt.items() if v is not None})
                merged.pop("backfilled", None)
                deduped[-1] = (dt, merged)
            elif not pt.get("backfilled"):
                deduped[-1] = (dt, pt)
        else:
            deduped.append((dt, pt))

    new_pt = build_history_point(snapshot)
    new_dt = _parse_iso_utc(new_pt.get("t")) or now_utc
    if (
        deduped
        and abs((new_dt - deduped[-1][0]).total_seconds()) < HISTORY_MIN_GAP_SECONDS
    ):
        deduped[-1] = (new_dt, new_pt)
    else:
        deduped.append((new_dt, new_pt))
        deduped.sort(key=lambda pair: pair[0])

    return {
        "updated_utc": snapshot.get("updated_utc"),
        "window_hours": HISTORY_WINDOW_HOURS,
        "points": [pt for _, pt in deduped],
    }


def enrich_dso_regions(
    dno_carbon: dict[str, dict[str, Any]],
    bmu_outputs: dict[str, dict[str, Any]],
    bmu_to_gsp: dict[str, str],
    stations: list[dict[str, Any]],
    total_gb_supply_mw: float,
    dno_solar_mw: dict[str, float] | None = None,
    mapped_station_bmus: set[str] | None = None,
) -> dict[str, dict[str, Any]]:
    """Enrich the 14 DNO/DSO regions with live BM supplier demand, estimated total
    demand, PV_Live embedded solar, embedded/VLP exports, in-area tx gen, and net balance.
    """
    solar_by_rid = dno_solar_mw or {}
    station_bmu_set: set[str] = set(mapped_station_bmus or ())
    if not station_bmu_set:
        for st in stations:
            for b in st.get("bmus") or []:
                bid = b.get("bmu_id") if isinstance(b, dict) else str(b)
                if bid:
                    station_bmu_set.add(bid)
    enriched: dict[str, dict[str, Any]] = {}
    for rid in range(1, 15):
        key = str(rid)
        base = dict(dno_carbon.get(key) or {"region_id": rid})
        base.update(
            {
                "bm_demand_mw": 0.0,
                "est_total_demand_mw": 0.0,
                "solar_mw": round(float(solar_by_rid.get(key) or 0.0), 1),
                "embedded_export_mw": 0.0,
                "tx_generation_mw": 0.0,
                "net_balance_mw": 0.0,
                "curtailed_mw": 0.0,
                "outage_mw": 0.0,
                "active_stations": 0,
                "active_supplier_bmus": 0,
            }
        )
        enriched[key] = base

    # 1. Aggregate live supplier (2__*) demand & embedded/VLP exports by GSP Group.
    for bmu_id, bmu in bmu_outputs.items():
        gsp = bmu_to_gsp.get(bmu_id)
        if not gsp and bmu_id.startswith("2__") and len(bmu_id) >= 4:
            cand = f"_{bmu_id[3]}"
            if cand in GSP_GROUP_TO_REGION_ID:
                gsp = cand
        rid = GSP_GROUP_TO_REGION_ID.get(gsp or "")
        if not rid:
            continue
        reg = enriched[str(rid)]
        mw = float(bmu.get("mw") or 0.0)

        if bmu_id.startswith("2__"):
            if abs(mw) > 0.1:
                reg["active_supplier_bmus"] += 1
            if mw < 0:
                reg["bm_demand_mw"] += -mw
            else:
                reg["embedded_export_mw"] += mw
        elif bmu_id.startswith(("E_", "V__")):
            # Exclude E_*/V__* BMUs already mapped to a station in `tx_generation_mw` to prevent double-counting.
            ngc_id = str(bmu.get("ngc_bmu_id") or bmu.get("ngc_id") or "")
            if (
                mw > 0
                and bmu_id not in station_bmu_set
                and (not ngc_id or ngc_id not in station_bmu_set)
            ):
                reg["embedded_export_mw"] += mw

    # 2. Aggregate in-area transmission power station generation, curtailment & outages.
    for st in stations:
        rid = st.get("dno_region_id")
        if not rid or str(rid) not in enriched:
            continue
        reg = enriched[str(rid)]
        reg["tx_generation_mw"] += float(st.get("mw") or 0.0)
        reg["curtailed_mw"] += float(st.get("curtailed_mw") or 0.0)
        reg["outage_mw"] += float(st.get("outage_mw") or 0.0)
        if abs(float(st.get("mw") or 0.0)) > 0.5:
            reg["active_stations"] += 1

    # 3. Scale BM-participating supplier demand proportionally to GB total supply
    #    to provide an intuitive total DSO demand estimate alongside exact BM demand.
    total_bm_demand = sum(r["bm_demand_mw"] for r in enriched.values())
    scale_factor = (
        (total_gb_supply_mw / total_bm_demand)
        if total_bm_demand > 500.0 and total_gb_supply_mw > 0
        else 1.0
    )

    for reg in enriched.values():
        reg["bm_demand_mw"] = round(reg["bm_demand_mw"], 1)
        reg["est_total_demand_mw"] = round(reg["bm_demand_mw"] * scale_factor, 1)
        reg["embedded_export_mw"] = round(reg["embedded_export_mw"], 1)
        reg["tx_generation_mw"] = round(reg["tx_generation_mw"], 1)
        reg["curtailed_mw"] = round(reg["curtailed_mw"], 1)
        reg["outage_mw"] = round(reg["outage_mw"], 1)
        reg["net_balance_mw"] = round(
            reg["tx_generation_mw"]
            + reg["embedded_export_mw"]
            + reg["solar_mw"]
            - reg["est_total_demand_mw"],
            1,
        )

    return enriched


def allocate_gsp_demand(
    gsps_registry: dict[str, Any],
    dno_regions: dict[str, dict[str, Any]],
) -> dict[str, float]:
    """Allocate each DSO's net transmission-level demand (gross DSO demand minus
    in-area embedded solar & embedded VLP/E_* generation sitting behind the GSPs)
    across its Grid Supply Points using NESO tRESP weights (`weight_in_dso`).
    Returns `{gsp_id: demand_mw}`.
    """
    result: dict[str, float] = {}
    for gsp in gsps_registry.get("gsps", []):
        gsp_id = gsp.get("id")
        if not gsp_id:
            continue
        rid = str(gsp.get("dno_region_id") or "")
        dso = dno_regions.get(rid)
        if dso:
            gross_dem = float(dso.get("est_total_demand_mw") or 0.0)
            emb_solar = max(0.0, float(dso.get("solar_mw") or 0.0))
            emb_export = max(0.0, float(dso.get("embedded_export_mw") or 0.0))
            # Embedded solar & distribution-connected generation offset transmission GSP offtake.
            dso_tx_demand = max(0.0, gross_dem - emb_solar - emb_export)
        else:
            dso_tx_demand = 0.0
        weight = float(gsp.get("weight_in_dso") or 0.0)
        result[gsp_id] = round(max(0.0, dso_tx_demand * weight), 1)
    return result


def solve_dc_power_flow_detailed(
    flow_model: dict[str, Any],
    stations: list[dict[str, Any]],
    interconnectors: list[dict[str, Any]],
    gsp_demand: dict[str, float],
) -> dict[str, Any]:
    """Solve lossless DC power flow (B * theta = P) on the pre-baked GB ETYS Supergrid
    graph using pure-stdlib Jacobi-preconditioned Conjugate Gradient.

    Returns a dict with:
      - `corridor_flows`: `{str(edge_id): flow_mw}` for all non-virtual corridors
      - `etys_site_flows`: `{site_id: [gen_mw, load_mw, net_mw, angle_deg]}`
      - `flop_transfers`: top active inter-FLOP net MW transfers
      - `pinch_points`: top highest-loaded transmission corridors (% thermal proxy)
    """
    buses = flow_model.get("buses") or []
    edges = flow_model.get("edges") or []
    n = len(buses)
    empty_res: dict[str, Any] = {
        "corridor_flows": {},
        "etys_site_flows": {},
        "flop_transfers": [],
        "pinch_points": [],
    }
    if n < 2 or not edges:
        return empty_res

    station_bus: dict[str, int] = flow_model.get("station_bus") or {}
    gsp_bus: dict[str, int] = flow_model.get("gsp_bus") or {}
    ic_bus: dict[str, int] = flow_model.get("ic_bus") or {}
    site_buses: dict[str, list[int]] = flow_model.get("site_buses") or {}
    slack_bus = int(flow_model.get("slack_bus") or 0)
    if not (0 <= slack_bus < n):
        slack_bus = 0

    # 1. Assemble nodal generation/interconnector injections and GSP demand sinks.
    gen_bus = [0.0] * n
    for st in stations:
        b_idx = station_bus.get(st.get("id", ""))
        if b_idx is not None and 0 <= b_idx < n:
            gen_bus[b_idx] += float(st.get("mw") or 0.0)

    for ic in interconnectors:
        b_idx = ic_bus.get(ic.get("fuel_type", ""))
        if b_idx is not None and 0 <= b_idx < n:
            gen_bus[b_idx] += float(ic.get("mw") or 0.0)

    load_bus = [0.0] * n
    for gsp_id, dem_mw in gsp_demand.items():
        b_idx = gsp_bus.get(gsp_id)
        if b_idx is not None and 0 <= b_idx < n and dem_mw > 0:
            load_bus[b_idx] += float(dem_mw)

    # Balance net transmission supply against aggregate GSP demand so unmapped/embedded
    # generation does not accumulate artificially at the single slack bus.
    total_gen_ic = sum(gen_bus)
    total_gsp_load = sum(load_bus)
    if total_gsp_load <= 1e-6:
        return empty_res
    if total_gen_ic > 1e-6:
        load_scale = total_gen_ic / total_gsp_load
    else:
        load_scale = 1.0

    scaled_load = [load_bus[i] * load_scale for i in range(n)]
    p = [gen_bus[i] - scaled_load[i] for i in range(n)]

    # 2. Build sparse weighted Laplacian B (adjacency + diagonal).
    adj: list[list[tuple[int, float]]] = [[] for _ in range(n)]
    diag = [0.0] * n
    for e in edges:
        u = int(e["u"])
        v = int(e["v"])
        b_val = float(e.get("b") or 0.0)
        if u == v or b_val <= 0.0 or not (0 <= u < n and 0 <= v < n):
            continue
        adj[u].append((v, b_val))
        adj[v].append((u, b_val))
        diag[u] += b_val
        diag[v] += b_val

    # Identify one reference (grounded) bus per connected component so B_red is SPD.
    ref_buses: set[int] = {slack_bus}
    visited = [False] * n

    def _bfs(start: int) -> None:
        stack = [start]
        visited[start] = True
        while stack:
            cur = stack.pop()
            for nb, _ in adj[cur]:
                if not visited[nb]:
                    visited[nb] = True
                    stack.append(nb)

    _bfs(slack_bus)
    for i in range(n):
        if not visited[i]:
            if diag[i] > 0.0:
                ref_buses.add(i)
                _bfs(i)
            else:
                visited[i] = True
                ref_buses.add(i)

    free = [i not in ref_buses and diag[i] > 0.0 for i in range(n)]
    inv_diag = [1.0 / diag[i] if free[i] else 0.0 for i in range(n)]

    # 3. Jacobi-preconditioned Conjugate Gradient for B_red * theta = P_red.
    theta = [0.0] * n
    r = [p[i] if free[i] else 0.0 for i in range(n)]
    norm_b = math.sqrt(sum(val * val for val in r))
    if norm_b > 1e-9:
        z = [r[i] * inv_diag[i] for i in range(n)]
        d = list(z)
        rz = sum(r[i] * z[i] for i in range(n))
        tol = 1e-6 * max(1.0, norm_b)
        max_iter = max(400, n * 5)

        for _ in range(max_iter):
            if rz <= 1e-24:
                break
            ad = [0.0] * n
            for i in range(n):
                if not free[i]:
                    continue
                acc = diag[i] * d[i]
                for nb, b_val in adj[i]:
                    if free[nb]:
                        acc -= b_val * d[nb]
                ad[i] = acc

            dad = sum(d[i] * ad[i] for i in range(n))
            if dad <= 1e-24:
                break
            alpha = rz / dad
            res_sq = 0.0
            for i in range(n):
                if free[i]:
                    theta[i] += alpha * d[i]
                    r[i] -= alpha * ad[i]
                    res_sq += r[i] * r[i]
            if math.sqrt(res_sq) <= tol:
                break

            rz_new = 0.0
            for i in range(n):
                if free[i]:
                    z[i] = r[i] * inv_diag[i]
                    rz_new += r[i] * z[i]
            beta = rz_new / rz
            for i in range(n):
                if free[i]:
                    d[i] = z[i] + beta * d[i]
            rz = rz_new

    # 4. Compute branch active power flows f_uv = b_uv * (theta_u - theta_v),
    #    FLOP-to-FLOP net transfers, and thermal pinch points.
    corridor_flows: dict[str, float] = {}
    flop_agg: dict[str, dict[str, Any]] = {}
    pinch_candidates: list[dict[str, Any]] = []

    for e in edges:
        if e.get("virtual"):
            continue
        u = int(e["u"])
        v = int(e["v"])
        b_val = float(e.get("b") or 0.0)
        flow_mw = round(b_val * (theta[u] - theta[v]), 1)
        corridor_flows[str(e["id"])] = flow_mw

        bu = buses[u]
        bv = buses[v]
        mid_lon = round((float(bu[0]) + float(bv[0])) * 0.5, 4)
        mid_lat = round((float(bu[1]) + float(bv[1])) * 0.5, 4)

        cap_mw = float(e.get("cap_mw") or 0.0)
        kv = int(e.get("kv") or 0)
        abs_mw = abs(flow_mw)
        u_site = str(e.get("u_site") or "")
        v_site = str(e.get("v_site") or "")
        if cap_mw > 0 and u_site != v_site and kv >= 275 and abs_mw >= 100.0:
            load_pct = round(100.0 * abs_mw / cap_mw, 1)
            pinch_candidates.append(
                {
                    "edge_id": int(e["id"]),
                    "name": str(e.get("name") or f"Corridor {e['id']}"),
                    "u_site": e.get("u_site", ""),
                    "v_site": e.get("v_site", ""),
                    "kv": kv,
                    "circuits": int(e.get("circuits") or 1),
                    "flow_mw": flow_mw,
                    "cap_mw": int(cap_mw),
                    "load_pct": load_pct,
                    "hvdc": bool(e.get("hvdc", False)),
                    "flop_pair": str(e.get("flop_pair") or ""),
                    "lat": mid_lat,
                    "lon": mid_lon,
                }
            )

        if e.get("inter_flop") and e.get("flop_pair"):
            fp_raw = str(e["flop_pair"])
            parts = [
                s.strip() for s in fp_raw.replace(",", "–").split("–") if s.strip()
            ]
            if len(parts) == 2 and parts[0] != parts[1]:
                fa, fb = parts[0], parts[1]
                # Canonical alphabetical key for aggregation; sign keeps consistent direction
                if fa < fb:
                    canon_key = f"{fa}–{fb}"
                    dir_mw = flow_mw
                    f1, f2 = fa, fb
                else:
                    canon_key = f"{fb}–{fa}"
                    dir_mw = -flow_mw
                    f1, f2 = fb, fa
                agg = flop_agg.get(canon_key)
                if agg is None:
                    flop_agg[canon_key] = {
                        "f1": f1,
                        "f2": f2,
                        "mw": dir_mw,
                        "circuits": int(e.get("circuits") or 1),
                        "lat_sum": mid_lat,
                        "lon_sum": mid_lon,
                        "cnt": 1,
                    }
                else:
                    agg["mw"] += dir_mw
                    agg["circuits"] += int(e.get("circuits") or 1)
                    agg["lat_sum"] += mid_lat
                    agg["lon_sum"] += mid_lon
                    agg["cnt"] += 1

    # Top 15 congested corridors ranked by loading % (tie-broken by |MW|)
    pinch_candidates.sort(key=lambda x: (-x["load_pct"], -abs(x["flow_mw"])))
    pinch_points = pinch_candidates[:15]

    # Top 16 active inter-FLOP transfers oriented positive (from_flop -> to_flop)
    flop_transfers: list[dict[str, Any]] = []
    for agg in flop_agg.values():
        net = round(agg["mw"], 1)
        if abs(net) < 15.0:
            continue
        if net >= 0:
            from_f, to_f, mw = agg["f1"], agg["f2"], net
        else:
            from_f, to_f, mw = agg["f2"], agg["f1"], abs(net)
        flop_transfers.append(
            {
                "pair": f"{from_f} → {to_f}",
                "from_flop": from_f,
                "to_flop": to_f,
                "mw": round(mw, 1),
                "circuits": agg["circuits"],
                "lat": round(agg["lat_sum"] / agg["cnt"], 4),
                "lon": round(agg["lon_sum"] / agg["cnt"], 4),
            }
        )
    flop_transfers.sort(key=lambda x: -x["mw"])
    flop_transfers = flop_transfers[:16]

    # Compact per-site live summary `[gen_mw, load_mw, net_mw, angle_deg]`
    # Scale dimensionless solver angle to approximate physical degrees (0° at slack bus)
    max_abs_theta = max((abs(t) for t in theta), default=1.0)
    deg_scale = (35.0 / max_abs_theta) if max_abs_theta > 1e-6 else 0.0
    etys_site_flows: dict[str, list[float]] = {}
    for site_id, b_list in site_buses.items():
        if not b_list:
            continue
        s_gen = sum(gen_bus[i] for i in b_list if 0 <= i < n)
        s_load = sum(scaled_load[i] for i in b_list if 0 <= i < n)
        s_net = sum(p[i] for i in b_list if 0 <= i < n)
        # Pick the highest-voltage busbar in b_list for the site's phase angle
        prim_i = max(
            (i for i in b_list if 0 <= i < n),
            key=lambda i: int(buses[i][3]) if len(buses[i]) > 3 else 0,
            default=b_list[0],
        )
        s_ang = theta[prim_i] * deg_scale if 0 <= prim_i < n else 0.0
        etys_site_flows[site_id] = [
            round(s_gen, 1),
            round(s_load, 1),
            round(s_net, 1),
            round(s_ang, 1),
        ]

    return {
        "corridor_flows": corridor_flows,
        "etys_site_flows": etys_site_flows,
        "flop_transfers": flop_transfers,
        "pinch_points": pinch_points,
    }


def compute_model_validation(
    fuel_mix: dict[str, Any],
    stations: list[dict[str, Any]],
    interconnectors: list[dict[str, Any]],
    flow_model: dict[str, Any] | None,
    corridor_flows: dict[str, float],
    boundaries: dict[str, Any],
    gsp_demand: dict[str, float],
) -> dict[str, Any]:
    """Cross-check mapped BMU generation against FUELINST and DC-solved boundary cuts against NESO."""
    gen_rows = (fuel_mix or {}).get("generation") or []
    fuelinst_by_fuel: dict[str, float] = {}
    solar_mw = 0.0
    for row in gen_rows:
        ft = str(row.get("fuel_type") or "").upper()
        mw = float(row.get("mw") or 0.0)
        if not ft:
            continue
        if ft == "SOLAR":
            solar_mw += mw
        else:
            fuelinst_by_fuel[ft] = fuelinst_by_fuel.get(ft, 0.0) + mw

    mapped_by_fuel: dict[str, float] = {}
    for st in stations or []:
        ft = str(st.get("fuel") or "OTHER").upper()
        if ft in ("BESS", "BATTERY"):
            ft = "OTHER"
        mapped_by_fuel[ft] = mapped_by_fuel.get(ft, 0.0) + float(st.get("mw") or 0.0)

    check_fuels = [
        "WIND",
        "CCGT",
        "NUCLEAR",
        "BIOMASS",
        "NPSHYD",
        "PS",
        "OCGT",
        "OTHER",
    ]
    by_fuel: list[dict[str, Any]] = []
    for ft in check_fuels:
        f_mw = fuelinst_by_fuel.get(ft, 0.0)
        m_mw = mapped_by_fuel.get(ft, 0.0)
        if abs(f_mw) < 5.0 and abs(m_mw) < 5.0:
            continue
        pct = round(100.0 * m_mw / f_mw, 1) if abs(f_mw) >= 5.0 else None
        by_fuel.append(
            {
                "fuel": ft,
                "mapped_mw": round(m_mw, 1),
                "fuelinst_mw": round(f_mw, 1),
                "pct": pct,
            }
        )

    tx_fuelinst_mw = sum(fuelinst_by_fuel.values())
    total_mapped_mw = sum(float(st.get("mw") or 0.0) for st in (stations or []))
    coverage_pct = (
        round(100.0 * total_mapped_mw / tx_fuelinst_mw, 1)
        if tx_fuelinst_mw > 10.0
        else None
    )

    net_ic_mw = sum(float(ic.get("mw") or 0.0) for ic in (interconnectors or []))
    total_gsp_mw = sum(float(v) for v in (gsp_demand or {}).values() if float(v) > 0.0)
    load_scale = (
        round((total_mapped_mw + net_ic_mw) / total_gsp_mw, 3)
        if total_gsp_mw > 10.0
        else 1.0
    )

    boundary_checks: list[dict[str, Any]] = []
    overloaded_count = 0
    max_load_pct = 0.0
    bus_count = 0
    if isinstance(flow_model, dict) and corridor_flows:
        buses = flow_model.get("buses") or []
        edges = flow_model.get("edges") or []
        bus_count = len(buses)
        # Approximate North->South latitude cuts across ETYS graph for live NESO comparison
        cut_defs = [
            ("B2", "North Scotland", 56.85),
            ("B6", "Scotland–England", 55.12),
            ("B7a", "North–Midlands", 53.55),
        ]
        cut_totals = {cid: 0.0 for cid, _, _ in cut_defs}
        for e in edges:
            if e.get("virtual"):
                continue
            eid = str(e.get("id"))
            fl = float(corridor_flows.get(eid, 0.0))
            cap_mw = float(e.get("cap_mw") or 0.0)
            kv = int(e.get("kv") or 0)
            if cap_mw > 0 and kv >= 275 and e.get("u_site") != e.get("v_site"):
                lp = 100.0 * abs(fl) / cap_mw
                max_load_pct = max(max_load_pct, lp)
                if lp > 100.0:
                    overloaded_count += 1
            u = int(e["u"])
            v = int(e["v"])
            if not (0 <= u < bus_count and 0 <= v < bus_count):
                continue
            lat_u = float(buses[u][1])
            lat_v = float(buses[v][1])
            for cid, _, cut_lat in cut_defs:
                if (lat_u > cut_lat) != (lat_v > cut_lat):
                    cut_totals[cid] += fl if lat_u > cut_lat else -fl

        for cid, cname, _ in cut_defs:
            b_rec = (boundaries or {}).get(cid)
            if not isinstance(b_rec, dict) or b_rec.get("flow_mw") is None:
                continue
            neso_mw = float(b_rec["flow_mw"])
            dc_mw = round(cut_totals[cid], 1)
            boundary_checks.append(
                {
                    "id": cid,
                    "name": cname,
                    "dc_mw": dc_mw,
                    "neso_mw": round(neso_mw, 1),
                    "diff_mw": round(dc_mw - neso_mw, 1),
                }
            )

    return {
        "mapped_gen_mw": round(total_mapped_mw, 1),
        "fuelinst_tx_mw": round(tx_fuelinst_mw, 1),
        "embedded_solar_mw": round(solar_mw, 1),
        "coverage_pct": coverage_pct,
        "load_scale": load_scale,
        "bus_count": bus_count,
        "overloaded_corridors": overloaded_count,
        "max_load_pct": round(max_load_pct, 1),
        "by_fuel": by_fuel,
        "boundaries": boundary_checks,
    }


def solve_dc_power_flow(
    flow_model: dict[str, Any],
    stations: list[dict[str, Any]],
    interconnectors: list[dict[str, Any]],
    gsp_demand: dict[str, float],
) -> dict[str, float]:
    """Backwards-compatible wrapper returning `{str(edge_id): flow_mw}`."""
    return solve_dc_power_flow_detailed(
        flow_model, stations, interconnectors, gsp_demand
    )["corridor_flows"]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Fetch live GB grid telemetry into site/data/live.json and rolling history.json"
    )
    parser.add_argument(
        "--pages-base-url",
        default=os.environ.get("PAGES_BASE_URL", "").strip() or None,
        help="Deployed GitHub Pages base URL for per-section fallback & 24h history continuity",
    )
    parser.add_argument(
        "--no-history",
        action="store_true",
        help="Skip writing rolling 24h site/data/history.json",
    )
    args = parser.parse_args(argv)

    now_utc = datetime.now(UTC)
    settlement_date, settlement_period = utc_to_settlement(now_utc)

    source_status: dict[str, str] = {}
    stale_sections: list[str] = []

    prev_live_loaded = False
    prev_live: dict[str, Any] | None = None

    def get_prev_live() -> dict[str, Any] | None:
        nonlocal prev_live_loaded, prev_live
        if not prev_live_loaded:
            prev_live = load_published_json(
                args.pages_base_url, "data/live.json", OUTPUT_PATH
            )
            prev_live_loaded = True
        return prev_live

    with ThreadPoolExecutor(max_workers=12) as pool:
        fut_outturn = pool.submit(fetch_json, ELEXON_OUTTURN_URL)
        fut_fuelinst = pool.submit(fetch_signed_fuelinst, now_utc)
        fut_remit = pool.submit(fetch_remit_stream, now_utc)
        fut_bounds = pool.submit(
            fetch_neso_boundaries, settlement_date, settlement_period
        )
        fut_embed = pool.submit(fetch_neso_embedded, settlement_date, settlement_period)
        fut_pvlive = pool.submit(fetch_pvlive_solar, now_utc)
        fut_hist24 = pool.submit(fetch_24h_demand_and_fuelhh, now_utc)
        fut_freq = pool.submit(fetch_frequency, now_utc)
        fut_drm = pool.submit(
            fetch_derated_margin, now_utc, settlement_date, settlement_period
        )
        fut_warn = pool.submit(fetch_system_warnings, now_utc)
        fut_price = pool.submit(fetch_imbalance_price, settlement_date)
        fut_carbon = pool.submit(fetch_dno_carbon)

        raw_outturn = None
        try:
            raw_outturn = fut_outturn.result()
            outturn_status = "ok"
        except Exception as exc:
            outturn_status = f"error: {exc}"
            print(f"Warning: outturn/current fetch failed ({exc}).", file=sys.stderr)

        signed_fuelinst, fuelinst_status = fut_fuelinst.result()
        remit_records, remit_status = fut_remit.result()
        boundaries, bounds_status = fut_bounds.result()
        embedded, embed_status = fut_embed.result()
        pv_nat_mw, pv_cap_mwp, solar_24h, dno_solar_mw, pvlive_status = (
            fut_pvlive.result()
        )
        demand_24h, fuelhh_24h, latest_indo_mw, hist24_status = fut_hist24.result()
        freq_data, freq_status = fut_freq.result()
        drm_data, drm_status = fut_drm.result()
        warn_data, warn_status = fut_warn.result()
        price_data, price_status = fut_price.result()
        dno_carbon, national_carbon, carbon_status = fut_carbon.result()

    # Apply NESO embedded fallback BEFORE build_fuel_mix so solar can fall back cleanly.
    if embed_status != "ok":
        prev = get_prev_live()
        if (
            prev
            and isinstance(prev.get("system"), dict)
            and prev["system"].get("embedded_wind_mw") is not None
        ):
            embedded = {
                "embedded_wind_mw": prev["system"].get("embedded_wind_mw"),
                "embedded_wind_capacity_mw": prev["system"].get(
                    "embedded_wind_capacity_mw"
                ),
                "embedded_solar_mw": prev["system"].get("embedded_solar_mw"),
                "embedded_solar_capacity_mw": prev["system"].get(
                    "embedded_solar_capacity_mw"
                ),
            }
            embed_status = f"fallback ({embed_status})"
            stale_sections.append("embedded")

    # Prefer Sheffield Solar PV_Live for live GB solar; fall back to NESO embedded solar.
    live_solar_mw: float | None = pv_nat_mw
    solar_label = "Solar (PV_Live)"
    if live_solar_mw is None and embedded.get("embedded_solar_mw") is not None:
        live_solar_mw = float(embedded["embedded_solar_mw"])
        solar_label = "Solar (NESO est.)"

    # If FUELINST/stream failed, preserve signed interconnector & PS flows from cached snapshot
    # so exporting interconnectors and pumping PS are not silently clamped to 0 MW.
    if fuelinst_status != "ok" and not signed_fuelinst:
        prev = get_prev_live()
        prev_fm = (prev or {}).get("fuel_mix") or {}
        cached_signed: dict[str, float] = {}
        for row in prev_fm.get("interconnectors") or []:
            ft = str(row.get("fuel_type") or "").upper()
            if ft and row.get("mw") is not None:
                cached_signed[ft] = float(row["mw"])
        for row in prev_fm.get("generation") or []:
            ft = str(row.get("fuel_type") or "").upper()
            if ft == "PS" and row.get("mw") is not None and float(row["mw"]) < 0:
                cached_signed[ft] = float(row["mw"])
        if cached_signed:
            signed_fuelinst = cached_signed
            fuelinst_status = f"fallback ({fuelinst_status})"
            stale_sections.append("signed_fuelinst")

    fuel_mix: dict[str, Any] = {}
    if outturn_status == "ok" and raw_outturn is not None:
        try:
            fuel_mix = build_fuel_mix(
                raw_outturn,
                signed_overrides=signed_fuelinst,
                embedded_solar_mw=live_solar_mw,
                solar_source_label=solar_label,
            )
        except Exception as exc:
            outturn_status = f"error: {exc}"
            print(f"Warning: build_fuel_mix failed ({exc}).", file=sys.stderr)

    if not fuel_mix:
        fuel_mix, outturn_status, fell_back = apply_section_fallback(
            fuel_mix, outturn_status, get_prev_live(), ("fuel_mix",)
        )
        if fell_back:
            stale_sections.append("fuel_mix")
        else:
            raise RuntimeError(
                f"Cannot build snapshot: Elexon outturn failed ({outturn_status}) "
                "and no published fallback live.json is available."
            )

    boundaries, bounds_status, fb_bounds = apply_section_fallback(
        boundaries,
        bounds_status,
        get_prev_live() if bounds_status != "ok" else None,
        ("boundaries",),
    )
    if fb_bounds:
        stale_sections.append("boundaries")

    dno_carbon, carbon_status, fb_carbon = apply_section_fallback(
        dno_carbon,
        carbon_status,
        get_prev_live() if carbon_status != "ok" else None,
        ("dno_carbon",),
    )
    if fb_carbon:
        stale_sections.append("dno_carbon")

    if freq_status != "ok":
        prev = get_prev_live()
        if (
            prev
            and isinstance(prev.get("system"), dict)
            and prev["system"].get("frequency_hz") is not None
        ):
            freq_data = {
                "frequency_hz": prev["system"].get("frequency_hz"),
                "frequency_utc": prev["system"].get("frequency_utc"),
                "frequency_trace": prev["system"].get("frequency_trace", []),
            }
            freq_status = f"fallback ({freq_status})"
            stale_sections.append("frequency")

    if drm_status != "ok":
        prev = get_prev_live()
        if (
            prev
            and isinstance(prev.get("system"), dict)
            and prev["system"].get("derated_margin_mw") is not None
        ):
            drm_data = {
                "derated_margin_mw": prev["system"].get("derated_margin_mw"),
                "lolp": prev["system"].get("lolp"),
                "margin_settlement_period": prev["system"].get(
                    "margin_settlement_period"
                ),
            }
            drm_status = f"fallback ({drm_status})"
            stale_sections.append("derated_margin")

    if price_status != "ok":
        prev = get_prev_live()
        if (
            prev
            and isinstance(prev.get("system"), dict)
            and prev["system"].get("imbalance_price_gbp_mwh") is not None
        ):
            price_data = {
                "imbalance_price_gbp_mwh": prev["system"].get(
                    "imbalance_price_gbp_mwh"
                ),
                "net_imbalance_volume_mw": prev["system"].get(
                    "net_imbalance_volume_mw"
                ),
                "imbalance_settlement_period": prev["system"].get(
                    "imbalance_settlement_period"
                ),
                "imbalance_settlement_date": prev["system"].get(
                    "imbalance_settlement_date"
                ),
            }
            price_status = f"fallback ({price_status})"
            stale_sections.append("imbalance_price")

    if warn_status != "ok":
        prev = get_prev_live()
        if (
            prev
            and isinstance(prev.get("system"), dict)
            and prev["system"].get("warnings")
        ):
            warn_data = {"warnings": prev["system"]["warnings"]}
            warn_status = f"fallback ({warn_status})"
            stale_sections.append("warnings")

    if not national_carbon:
        prev = get_prev_live()
        if (
            prev
            and isinstance(prev.get("system"), dict)
            and prev["system"].get("national_carbon_gco2_kwh") is not None
        ):
            national_carbon = {
                "national_carbon_gco2_kwh": prev["system"].get(
                    "national_carbon_gco2_kwh"
                ),
                "national_carbon_index": prev["system"].get("national_carbon_index"),
            }

    source_status["elexon_outturn"] = outturn_status
    source_status["elexon_fuelinst"] = fuelinst_status
    source_status["elexon_remit"] = remit_status
    source_status["neso_boundaries"] = bounds_status
    source_status["neso_embedded"] = embed_status
    source_status["pvlive_solar"] = pvlive_status
    source_status["elexon_demand_24h"] = hist24_status
    source_status["elexon_frequency"] = freq_status
    source_status["elexon_lolpdrm"] = drm_status
    source_status["elexon_warnings"] = warn_status
    source_status["elexon_system_prices"] = price_status
    source_status["carbon_intensity"] = carbon_status

    stations: list[dict[str, Any]] = []
    unmapped_over_20mw: list[dict[str, Any]] = []
    bmu_outputs: dict[str, dict[str, Any]] = {}
    bmu_to_gsp: dict[str, str] = {}

    if STATIONS_STATIC_PATH.exists():
        static_registry = json.loads(STATIONS_STATIC_PATH.read_text(encoding="utf-8"))
        bmu_to_gsp = static_registry.get("bmu_to_gsp", {})
        pn_records, boalf_records, bal_status = fetch_balancing_feeds(
            settlement_date, settlement_period
        )
        source_status.update(bal_status)
        boalf_failed_completely = str(bal_status.get("elexon_boalf") or "").startswith(
            "error"
        )
        if (
            bal_status.get("elexon_pn") == "ok"
            and pn_records
            and not boalf_failed_completely
        ):
            bmu_outputs = compute_bmu_outputs(pn_records, boalf_records, now_utc)
            outages_by_station = process_remit_outages(
                remit_records, static_registry.get("bmu_to_station", {}), now_utc
            )
            if remit_status != "ok" and not outages_by_station:
                prev = get_prev_live()
                if prev and isinstance(prev.get("stations"), list):
                    for ps in prev["stations"]:
                        if ps.get("outages"):
                            outages_by_station[ps["id"]] = ps["outages"]
                    if outages_by_station:
                        remit_status = f"fallback ({remit_status})"
                        source_status["elexon_remit"] = remit_status
                        stale_sections.append("remit_outages")
            stations, unmapped_over_20mw = aggregate_stations(
                static_registry, bmu_outputs, outages_by_station=outages_by_station
            )
        else:
            fallback_reason = (
                bal_status.get("elexon_boalf", "boalf_error")
                if boalf_failed_completely
                else bal_status.get("elexon_pn", "empty")
            )
            stations, pn_fb_status, fb_stations = apply_section_fallback(
                stations,
                fallback_reason,
                get_prev_live(),
                ("stations",),
            )
            if boalf_failed_completely:
                source_status["elexon_boalf"] = pn_fb_status
            else:
                source_status["elexon_pn"] = pn_fb_status
            if fb_stations:
                stale_sections.append("stations")
    else:
        source_status["stations_registry"] = "missing (run scripts/build_static.py)"
        print(
            f"Warning: {STATIONS_STATIC_PATH} not found; skipping station mapping.",
            file=sys.stderr,
        )

    if dno_carbon or bmu_outputs:
        # Backfill any missing regional PV_Live solar entries from previous snapshot
        if len(dno_solar_mw) < 14:
            prev = get_prev_live()
            prev_dno = (prev or {}).get("dno_carbon") or {}
            for rid in range(1, 15):
                if rid not in dno_solar_mw:
                    old_sol = (prev_dno.get(str(rid)) or {}).get("solar_mw")
                    if old_sol is not None:
                        dno_solar_mw[rid] = float(old_sol)
        if bmu_outputs:
            mapped_station_bmus = (
                set(static_registry.get("bmu_to_station", {}).keys())
                if STATIONS_STATIC_PATH.exists()
                else set()
            )
            dno_carbon = enrich_dso_regions(
                dno_carbon,
                bmu_outputs,
                bmu_to_gsp,
                stations,
                float(fuel_mix.get("summary", {}).get("total_supply_mw") or 0.0),
                dno_solar_mw=dno_solar_mw,
                mapped_station_bmus=mapped_station_bmus,
            )
        else:
            # Preserve cached DSO demand/balance from previous snapshot when PN is unavailable.
            prev = get_prev_live()
            prev_dno = (prev or {}).get("dno_carbon") or {}
            for k, reg in dno_carbon.items():
                old = prev_dno.get(k) or {}
                for fld in (
                    "bm_demand_mw",
                    "est_total_demand_mw",
                    "solar_mw",
                    "embedded_export_mw",
                    "tx_generation_mw",
                    "net_balance_mw",
                    "curtailed_mw",
                    "outage_mw",
                    "active_stations",
                    "active_supplier_bmus",
                ):
                    if fld not in reg and fld in old:
                        reg[fld] = old[fld]

    gsp_demand: dict[str, float] = {}
    if GSPS_STATIC_PATH.exists() and dno_carbon:
        try:
            gsps_registry = json.loads(GSPS_STATIC_PATH.read_text(encoding="utf-8"))
            gsp_demand = allocate_gsp_demand(gsps_registry, dno_carbon)
        except Exception as exc:
            print(f"Warning: GSP demand allocation failed ({exc}).", file=sys.stderr)
        if not any(v > 0.0 for v in gsp_demand.values()):
            gsp_demand, _, fb_gsp = apply_section_fallback(
                {}, "empty", get_prev_live(), ("gsp_demand",)
            )
            if fb_gsp:
                stale_sections.append("gsp_demand")

    corridor_flows: dict[str, float] = {}
    etys_site_flows: dict[str, list[float]] = {}
    flop_transfers: list[dict[str, Any]] = []
    pinch_points: list[dict[str, Any]] = []
    flow_model: dict[str, Any] | None = None
    if FLOW_MODEL_STATIC_PATH.exists() and stations:
        try:
            flow_model = json.loads(FLOW_MODEL_STATIC_PATH.read_text(encoding="utf-8"))
            dc_res = solve_dc_power_flow_detailed(
                flow_model,
                stations,
                fuel_mix.get("interconnectors") or [],
                gsp_demand,
            )
            corridor_flows = dc_res["corridor_flows"]
            etys_site_flows = dc_res["etys_site_flows"]
            flop_transfers = dc_res["flop_transfers"]
            pinch_points = dc_res["pinch_points"]
        except Exception as exc:
            print(f"Warning: DC power flow solver failed ({exc}).", file=sys.stderr)
        if not corridor_flows:
            prev = get_prev_live()
            corridor_flows, _, fb_cf = apply_section_fallback(
                {}, "empty", prev, ("corridor_flows",)
            )
            if fb_cf:
                etys_site_flows = (prev or {}).get("etys_site_flows") or {}
                flop_transfers = (prev or {}).get("flop_transfers") or []
                pinch_points = (prev or {}).get("pinch_points") or []
                stale_sections.append("corridor_flows")

    model_validation = compute_model_validation(
        fuel_mix,
        stations,
        fuel_mix.get("interconnectors") or [],
        flow_model,
        corridor_flows,
        boundaries,
        gsp_demand,
    )

    if latest_indo_mw is None:
        prev = get_prev_live()
        if prev and isinstance(prev.get("system"), dict):
            latest_indo_mw = prev["system"].get("indo_demand_mw")

    active_stations = [s for s in stations if abs(s["mw"]) > 0.5]
    mapped_mw = round(sum(s["mw"] for s in stations), 1)
    total_curtailed_mw = round(sum(s["curtailed_mw"] for s in stations), 1)
    curtailed_station_count = sum(1 for s in stations if s["curtailed_mw"] > 0.5)
    outage_station_count = sum(1 for s in stations if s["outage_mw"] > 0.5)
    total_outage_mw = round(sum(s["outage_mw"] for s in stations), 1)

    gb_demand_mw = (
        round(latest_indo_mw + float(live_solar_mw or 0.0), 1)
        if latest_indo_mw is not None
        else None
    )
    system_telemetry: dict[str, Any] = {
        **freq_data,
        **drm_data,
        **price_data,
        **warn_data,
        **national_carbon,
        "indo_demand_mw": latest_indo_mw,
        "gb_demand_mw": gb_demand_mw,
        "pvlive_solar_mw": pv_nat_mw,
        "pvlive_solar_capacity_mwp": pv_cap_mwp,
        "pvlive_updated_utc": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ")
        if pv_nat_mw is not None
        else None,
        "embedded_wind_mw": embedded.get("embedded_wind_mw"),
        "embedded_wind_capacity_mw": embedded.get("embedded_wind_capacity_mw"),
        "embedded_solar_mw": live_solar_mw
        if live_solar_mw is not None
        else embedded.get("embedded_solar_mw"),
        "embedded_solar_capacity_mw": pv_cap_mwp
        if pv_cap_mwp is not None
        else embedded.get("embedded_solar_capacity_mw"),
    }

    snapshot = {
        "updated_utc": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "settlement_date": settlement_date,
        "settlement_period": settlement_period,
        "system": system_telemetry,
        "fuel_mix": fuel_mix,
        "boundaries": boundaries,
        "dno_carbon": dno_carbon,
        "gsp_demand": gsp_demand,
        "corridor_flows": corridor_flows,
        "etys_site_flows": etys_site_flows,
        "flop_transfers": flop_transfers,
        "pinch_points": pinch_points,
        "validation": model_validation,
        "stations": stations,
        "meta": {
            "source_status": source_status,
            "stale_sections": stale_sections,
            "station_summary": {
                "total_stations": len(stations),
                "active_stations": len(active_stations),
                "mapped_generation_mw": mapped_mw,
                "curtailed_wind_mw": total_curtailed_mw,
                "curtailed_stations": curtailed_station_count,
                "outage_stations": outage_station_count,
                "total_outage_mw": total_outage_mw,
            },
            "unmapped_bmus_over_20mw": unmapped_over_20mw,
        },
    }

    write_snapshot(snapshot, OUTPUT_PATH)

    history_note = ""
    if not args.no_history:
        prev_hist = load_published_json(
            args.pages_base_url, "data/history.json", HISTORY_OUTPUT_PATH
        )
        history_payload = update_rolling_history(
            prev_hist,
            snapshot,
            now_utc,
            demand_24h=demand_24h,
            fuelhh_24h=fuelhh_24h,
            solar_24h=solar_24h,
        )
        write_snapshot(history_payload, HISTORY_OUTPUT_PATH)
        history_note = f" | history {len(history_payload['points'])} pts"

    summary = fuel_mix["summary"]
    size_kb = OUTPUT_PATH.stat().st_size / 1024
    hz_str = (
        f"{freq_data['frequency_hz']:.3f} Hz"
        if freq_data.get("frequency_hz")
        else "freq n/a"
    )
    price_str = (
        f"£{price_data['imbalance_price_gbp_mwh']:.2f}/MWh"
        if price_data.get("imbalance_price_gbp_mwh") is not None
        else "price n/a"
    )
    drm_str = (
        f"DRM {drm_data['derated_margin_mw']:,.0f} MW"
        if drm_data.get("derated_margin_mw") is not None
        else "DRM n/a"
    )
    stale_note = f" | stale={stale_sections}" if stale_sections else ""
    print(
        f"Wrote {OUTPUT_PATH.relative_to(REPO_ROOT)} ({size_kb:.1f} KB) | "
        f"{settlement_date} SP {settlement_period} | "
        f"{hz_str} | {drm_str} | {price_str} | "
        f"supply {summary['total_supply_mw']:,.0f} MW | "
        f"stations {len(active_stations)}/{len(stations)} active ({mapped_mw:,.0f} MW) | "
        f"DNO carbon {len(dno_carbon)} regions{history_note}{stale_note}"
    )

    if unmapped_over_20mw:
        print(
            f"Unmapped active BMUs > {UNMAPPED_BMU_THRESHOLD_MW:.0f} MW "
            f"({len(unmapped_over_20mw)} — add to data/manual_bmu_overrides.json):",
            file=sys.stderr,
        )
        for row in unmapped_over_20mw[:25]:
            print(
                f"  - {row['bmu_id']} (NGC: {row['ngc_bmu_id'] or '—'}): "
                f"{row['mw']:+.1f} MW (FPN {row['fpn_mw']:+.1f} MW)",
                file=sys.stderr,
            )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
