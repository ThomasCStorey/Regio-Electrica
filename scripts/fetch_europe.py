#!/usr/bin/env python3
"""Fetch live European electricity system telemetry (Phase 1 — 100% keyless open data).

Python 3.12+ standard library only so scheduled GitHub Actions runs stay fast
with zero package installs.

Sources:
- Fraunhofer ISE Energy-Charts API (`https://api.energy-charts.info`, CC BY 4.0, keyless):
  - `/price?bzn=...`        -> Current Day-Ahead spot prices (EUR/MWh) across ~40 bidding zones
  - `/public_power?country=`-> Generation mix by fuel (MW), Load (MW), Renewable share
  - `/cbpf?country=`        -> Measured cross-border physical power flows (GW -> MW)
- Netzfrequenz (`https://www.netzfrequenz.info/json/act.json`, keyless): Continental Europe Hz
- Statnett (`https://driftsdata.statnett.no/restapi/Frequency/BySecond`, keyless): Nordic Hz
- Local `site/data/live.json` (Elexon + PV_Live + Carbon Intensity): GB zone & GB Hz

Writes `site/data/europe_live.json` (untracked in Git, generated fresh in GitHub Actions).
"""

from __future__ import annotations

import argparse
import email.utils
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
ZONES_STATIC_PATH = REPO_ROOT / "site" / "static" / "europe_zones.geojson"
BORDERS_STATIC_PATH = REPO_ROOT / "site" / "static" / "europe_borders.geojson"
GB_LIVE_PATH = REPO_ROOT / "site" / "data" / "live.json"
OUTPUT_PATH = REPO_ROOT / "site" / "data" / "europe_live.json"

EC_BASE = "https://api.energy-charts.info"
NETZFREQ_URL = "https://www.netzfrequenz.info/json/act.json"
STATNETT_FREQ_URL = "https://driftsdata.statnett.no/restapi/Frequency/BySecond"

REQUEST_TIMEOUT = 12
MAX_RETRIES = 1

# Energy-Charts country names in `cbpf` -> lowercase ISO-2 country code
CBPF_NAME_TO_CC: dict[str, str] = {
    "Austria": "at",
    "Belgium": "be",
    "Bulgaria": "bg",
    "Croatia": "hr",
    "Czech Republic": "cz",
    "Czechia": "cz",
    "Denmark": "dk",
    "Estonia": "ee",
    "Finland": "fi",
    "France": "fr",
    "Germany": "de",
    "Greece": "gr",
    "Hungary": "hu",
    "Ireland": "ie",
    "Italy": "it",
    "Latvia": "lv",
    "Lithuania": "lt",
    "Luxembourg": "de",
    "Malta": "mt",
    "Montenegro": "me",
    "Netherlands": "nl",
    "Norway": "no",
    "Poland": "pl",
    "Portugal": "pt",
    "Romania": "ro",
    "Serbia": "rs",
    "Slovakia": "sk",
    "Slovenia": "si",
    "Spain": "es",
    "Sweden": "se",
    "Switzerland": "ch",
    "United Kingdom": "gb",
    "Great Britain": "gb",
}

# Hub countries whose `cbpf` endpoints collectively cover all mapped European borders (including HR-RS)
CBPF_HUB_COUNTRIES: tuple[str, ...] = (
    "de",
    "fr",
    "no",
    "se",
    "fi",
    "nl",
    "be",
    "ch",
    "at",
    "it",
    "es",
    "pt",
    "pl",
    "cz",
    "hu",
    "ro",
    "bg",
    "lt",
    "ee",
    "dk",
    "si",
    "hr",
)

# Energy-Charts `public_power` country codes (all countries in europe_zones except gb)
POWER_COUNTRIES: tuple[str, ...] = (
    "at", "be", "bg", "ch", "cy", "cz", "de", "dk", "ee", "es", "fi", "fr",
    "gr", "hr", "hu", "ie", "it", "lt", "lv", "nl", "no", "pl", "pt",
    "ro", "rs", "se", "si", "sk",
)

# Non-generation series included in Energy-Charts `public_power`
EC_NON_GEN_NAMES: set[str] = {
    "load",
    "residual load",
    "cross border electricity trading",
    "renewable share of load",
    "renewable share of generation",
    "hydro pumped storage consumption",
}

# IPCC median lifecycle carbon intensity (gCO2eq/kWh) by normalized fuel bucket
CARBON_FACTORS_GCO2_KWH: dict[str, float] = {
    "NUCLEAR": 12.0,
    "WIND": 11.0,
    "SOLAR": 45.0,
    "HYDRO": 24.0,
    "GEOTHERMAL": 38.0,
    "BIOMASS": 230.0,
    "GAS": 490.0,
    "OIL": 650.0,
    "COAL": 820.0,
    "LIGNITE": 1050.0,
    "STORAGE": 150.0,
    "OTHER": 350.0,
}

RENEWABLE_BUCKETS = {"WIND", "SOLAR", "HYDRO", "GEOTHERMAL", "BIOMASS"}
LOW_CARBON_BUCKETS = RENEWABLE_BUCKETS | {"NUCLEAR"}


def classify_ec_fuel(raw_name: str) -> tuple[str, str] | None:
    """Map an Energy-Charts `production_types` name to `(bucket, label)`, or None if non-generation."""
    low = (raw_name or "").strip().lower()
    if not low or low in EC_NON_GEN_NAMES:
        return None
    if "consumption" in low or "share of" in low or "load" == low or "residual" in low:
        return None
    if "nuclear" in low:
        return "NUCLEAR", "Nuclear"
    if "wind" in low:
        return "WIND", "Wind"
    if "solar" in low:
        return "SOLAR", "Solar"
    if "pumped storage" in low:
        return "STORAGE", "Pumped Storage"
    if "hydro" in low or "marine" in low:
        return "HYDRO", "Hydro"
    if "geothermal" in low:
        return "GEOTHERMAL", "Geothermal"
    if "biomass" in low:
        return "BIOMASS", "Biomass"
    if "lignite" in low or "brown coal" in low or "peat" in low:
        return "LIGNITE", "Lignite"
    if "hard coal" in low or "coal" in low:
        return "COAL", "Coal"
    if "gas" in low:
        return "GAS", "Gas"
    if "oil" in low or "shale" in low:
        return "OIL", "Oil"
    return "OTHER", "Other"


def fetch_json(url: str) -> Any:
    """Fetch JSON over HTTPS with polite retry & 429 Retry-After backoff."""
    last_err: Exception | None = None
    for attempt in range(MAX_RETRIES + 1):
        try:
            req = urllib.request.Request(
                url,
                headers={
                    "Accept": "application/json",
                    "User-Agent": "RegioElectrica/0.7 (+https://github.com)",
                },
            )
            with urllib.request.urlopen(req, timeout=REQUEST_TIMEOUT) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            last_err = exc
            if exc.code == 429 and attempt < MAX_RETRIES:
                raw_ra = exc.headers.get("Retry-After")
                retry_after = 2.0 * (attempt + 1)
                if raw_ra:
                    try:
                        retry_after = float(raw_ra)
                    except ValueError:
                        try:
                            ra_dt = email.utils.parsedate_to_datetime(raw_ra)
                            retry_after = max(1.0, (ra_dt - datetime.now(UTC)).total_seconds())
                        except Exception:
                            pass
                time.sleep(min(max(0.5, retry_after), 6.0))
                continue
            if exc.code in (500, 502, 503, 504) and attempt < MAX_RETRIES:
                time.sleep(1.5 * (attempt + 1))
                continue
            raise
        except Exception as exc:
            last_err = exc
            if attempt < MAX_RETRIES:
                time.sleep(1.5 * (attempt + 1))
                continue
            raise
    raise RuntimeError(f"Failed to fetch {url}: {last_err}")


def load_published_json(
    pages_base_url: str | None, relative_path: str, local_path: Path
) -> dict[str, Any] | None:
    if pages_base_url:
        url = f"{pages_base_url.rstrip('/')}/{relative_path.lstrip('/')}"
        try:
            data = fetch_json(url)
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    if local_path.exists():
        try:
            data = json.loads(local_path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return None


def parse_ec_price_payload(payload: dict[str, Any], now_ts: int) -> tuple[float | None, str | None]:
    """Extract the current-hour Day-Ahead spot price (EUR/MWh) from Energy-Charts `/price`."""
    ts_list = payload.get("unix_seconds") or []
    prices = payload.get("price") or []
    if not ts_list or not prices:
        return None, None

    best_idx: int | None = None
    for i, t in enumerate(ts_list):
        if i >= len(prices) or prices[i] is None:
            continue
        if int(t) <= now_ts:
            best_idx = i
        elif best_idx is None:
            best_idx = i
            break
    if best_idx is None:
        return None, None
    val = round(float(prices[best_idx]), 2)
    iso = datetime.fromtimestamp(int(ts_list[best_idx]), UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    return val, iso


def parse_ec_public_power_payload(payload: dict[str, Any], now_ts: int) -> dict[str, Any] | None:
    """Extract latest generation mix, load, net trade, renewable %, and carbon intensity."""
    ts_list = payload.get("unix_seconds") or []
    prod_types = payload.get("production_types") or []
    if not ts_list or not prod_types:
        return None

    # Walk backward from current UTC time to find the latest populated timestamp.
    start_idx = max((i for i, t in enumerate(ts_list) if int(t) <= now_ts), default=0)
    chosen_idx: int | None = None
    for idx in range(start_idx, max(-1, start_idx - 24), -1):
        gen_sum = 0.0
        for pt in prod_types:
            if classify_ec_fuel(pt.get("name", "")) is None:
                continue
            arr = pt.get("data") or []
            if idx < len(arr) and arr[idx] is not None and float(arr[idx]) > 0:
                gen_sum += float(arr[idx])
        if gen_sum > 10.0:
            chosen_idx = idx
            break

    if chosen_idx is None:
        return None

    buckets: dict[str, float] = {}
    load_mw: float | None = None
    net_trade_mw: float | None = None
    pumping_mw: float = 0.0

    for pt in prod_types:
        raw_name = str(pt.get("name") or "")
        arr = pt.get("data") or []
        if chosen_idx >= len(arr) or arr[chosen_idx] is None:
            continue
        val = float(arr[chosen_idx])
        low = raw_name.strip().lower()
        if low == "load":
            load_mw = round(val, 1)
            continue
        if low == "cross border electricity trading":
            net_trade_mw = round(val, 1)
            continue
        if low == "hydro pumped storage consumption":
            pumping_mw = round(-abs(val), 1)
            continue
        classified = classify_ec_fuel(raw_name)
        if classified is None:
            continue
        bucket, _ = classified
        if val > 0:
            buckets[bucket] = round(buckets.get(bucket, 0.0) + val, 1)

    total_gen_mw = round(sum(buckets.values()), 1)
    if total_gen_mw <= 0:
        return None

    ren_mw = round(sum(v for k, v in buckets.items() if k in RENEWABLE_BUCKETS), 1)
    low_c_mw = round(sum(v for k, v in buckets.items() if k in LOW_CARBON_BUCKETS), 1)
    co2_weighted = sum(v * CARBON_FACTORS_GCO2_KWH.get(k, 350.0) for k, v in buckets.items())
    carbon_g = round(co2_weighted / total_gen_mw)

    if net_trade_mw is None and load_mw is not None:
        net_trade_mw = round(load_mw - total_gen_mw, 1)
    # Convention: net_export_mw > 0 means net exporter (generation > load)
    net_balance_mw = (
        round(-net_trade_mw, 1)
        if net_trade_mw is not None
        else (round(total_gen_mw - load_mw, 1) if load_mw is not None else 0.0)
    )

    top_fuels = sorted(
        (
            {
                "fuel": k,
                "mw": round(v, 1),
                "pct": round((v / total_gen_mw) * 100.0, 1),
            }
            for k, v in buckets.items()
            if v > 0.5
        ),
        key=lambda r: r["mw"],
        reverse=True,
    )

    inferred_load = (
        load_mw
        if load_mw is not None
        else round(max(0.0, total_gen_mw - net_balance_mw), 1)
    )
    iso = datetime.fromtimestamp(int(ts_list[chosen_idx]), UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    return {
        "timestamp_utc": iso,
        "generation_mw": total_gen_mw,
        "load_mw": inferred_load,
        "net_balance_mw": net_balance_mw,
        "pumping_mw": pumping_mw,
        "renewable_mw": ren_mw,
        "renewable_pct": round((ren_mw / total_gen_mw) * 100.0, 1),
        "low_carbon_mw": low_c_mw,
        "low_carbon_pct": round((low_c_mw / total_gen_mw) * 100.0, 1),
        "carbon_gco2_kwh": carbon_g,
        "fuels": top_fuels,
    }


def parse_ec_cbpf_payload(
    country_cc: str, payload: dict[str, Any], now_ts: int
) -> dict[str, float]:
    """Extract latest measured cross-border physical flows for `country_cc` in MW.

    Returns `{neighbor_cc: mw}` where positive means import INTO `country_cc`
    and negative means export OUT OF `country_cc` (matching Energy-Charts `cbpf` sign).
    """
    ts_list = payload.get("unix_seconds") or []
    countries = payload.get("countries") or []
    if not ts_list or not countries:
        return {}

    start_idx = max((i for i, t in enumerate(ts_list) if int(t) <= now_ts), default=0)
    # Pick the freshest timestamp in the last 4 hours that has the most active non-zero borders.
    best_idx = start_idx
    best_score = -1
    for idx in range(start_idx, max(-1, start_idx - 16), -1):
        nonzero = 0
        for c in countries:
            name = str(c.get("name") or "")
            if name.lower() == "sum":
                continue
            arr = c.get("data") or []
            if idx < len(arr) and arr[idx] is not None and abs(float(arr[idx])) > 0.002:
                nonzero += 1
        if nonzero > best_score:
            best_score = nonzero
            best_idx = idx
        if nonzero >= max(1, len(countries) - 2):
            break

    out: dict[str, float] = {}
    for c in countries:
        name = str(c.get("name") or "").strip()
        if name.lower() == "sum":
            continue
        nb_cc = CBPF_NAME_TO_CC.get(name)
        if not nb_cc or nb_cc == country_cc:
            continue
        arr = c.get("data") or []
        if best_idx < len(arr) and arr[best_idx] is not None:
            # Energy-Charts cbpf is in GW -> convert to MW
            mw = round(float(arr[best_idx]) * 1000.0, 1)
            out[nb_cc] = round(out.get(nb_cc, 0.0) + mw, 1)
    return out


def fetch_sync_frequencies(gb_live: dict[str, Any] | None) -> dict[str, dict[str, Any]]:
    """Fetch keyless live grid frequencies for Continental Europe, Nordic, and GB."""
    freqs: dict[str, dict[str, Any]] = {}

    # 1. Continental Europe (Netzfrequenz.info)
    try:
        val = fetch_json(NETZFREQ_URL)
        if isinstance(val, (int, float)) and 48.0 < float(val) < 52.0:
            freqs["CE"] = {
                "name": "Continental Europe",
                "short": "Cont. EU",
                "hz": round(float(val), 3),
                "source": "netzfrequenz.info",
            }
    except Exception as exc:
        print(f"Warning: CE frequency fetch failed ({exc}).", file=sys.stderr)

    # 2. Nordic Synchronous Area (Statnett)
    try:
        data = fetch_json(STATNETT_FREQ_URL)
        meas = data.get("Measurements") if isinstance(data, dict) else None
        if isinstance(meas, list) and meas:
            latest = float(meas[-1])
            if 48.0 < latest < 52.0:
                freqs["Nordic"] = {
                    "name": "Nordic Grid",
                    "short": "Nordic",
                    "hz": round(latest, 3),
                    "source": "Statnett",
                }
    except Exception as exc:
        print(f"Warning: Nordic frequency fetch failed ({exc}).", file=sys.stderr)

    # 3. Great Britain (from local live.json)
    gb_hz = (gb_live or {}).get("system", {}).get("frequency_hz")
    if gb_hz is not None:
        freqs["GB"] = {
            "name": "Great Britain",
            "short": "GB",
            "hz": round(float(gb_hz), 3),
            "source": "Elexon BMRS",
        }

    # 4. All-Island Ireland (best-effort EirGrid Smart Grid Dashboard public feed)
    try:
        from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
        try:
            dublin_now = datetime.now(ZoneInfo("Europe/Dublin"))
        except ZoneInfoNotFoundError:
            dublin_now = datetime.now(UTC)
        months_en = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
        today = f"{dublin_now.day:02d}-{months_en[dublin_now.month - 1]}-{dublin_now.year}"
        ie_url = (
            "https://www.smartgriddashboard.com/DashboardService.svc/data"
            f"?area=frequency&region=ROI&datefrom={today}+00%3A00&dateto={today}+23%3A59"
        )
        req = urllib.request.Request(
            ie_url,
            headers={
                "Accept": "application/json",
                "Referer": "https://www.smartgriddashboard.com/",
                "User-Agent": "Mozilla/5.0 RegioElectrica/1.0 (+https://github.com)",
            },
        )
        with urllib.request.urlopen(req, timeout=6) as resp:
            ie_data = json.loads(resp.read().decode("utf-8", errors="replace"))
        ie_rows = [
            r for r in (ie_data.get("Rows") or [])
            if isinstance(r, dict) and r.get("Value") is not None
        ]
        if ie_rows:
            ie_hz = float(ie_rows[-1]["Value"])
            if 48.0 < ie_hz < 52.0:
                freqs["IE"] = {
                    "name": "All-Island Ireland",
                    "short": "Ireland",
                    "hz": round(ie_hz, 3),
                    "source": "EirGrid",
                }
    except Exception:
        # EirGrid occasionally returns 503; omit silently and preserve cached fallback
        pass

    return freqs


def build_gb_europe_entry(gb_live: dict[str, Any] | None) -> dict[str, Any] | None:
    """Convert local GB `live.json` into a unified European country summary."""
    if not isinstance(gb_live, dict):
        return None
    fm = gb_live.get("fuel_mix") or {}
    summary = fm.get("summary") or {}
    sys_data = gb_live.get("system") or {}
    gen_rows = fm.get("generation") or []

    buckets: dict[str, float] = {}
    pumping_mw = 0.0
    for row in gen_rows:
        ft = str(row.get("fuel_type") or "").upper()
        mw = float(row.get("mw") or 0.0)
        if mw < 0:
            if ft in ("PS", "BESS", "BATTERY"):
                pumping_mw += abs(mw)
            continue
        if mw == 0:
            continue
        if ft in ("CCGT", "OCGT"):
            b = "GAS"
        elif ft == "NPSHYD":
            b = "HYDRO"
        elif ft in ("PS", "BESS", "BATTERY"):
            b = "STORAGE"
        elif ft in ("WIND", "SOLAR", "NUCLEAR", "BIOMASS", "COAL", "OIL"):
            b = ft
        else:
            b = "OTHER"
        buckets[b] = round(buckets.get(b, 0.0) + mw, 1)

    total_gen = round(sum(buckets.values()), 1) or 1.0
    fuels = sorted(
        (
            {"fuel": k, "mw": round(v, 1), "pct": round((v / total_gen) * 100.0, 1)}
            for k, v in buckets.items()
        ),
        key=lambda r: r["mw"],
        reverse=True,
    )
    net_ic = float(summary.get("net_interconnector_mw") or 0.0)
    # net_balance_mw > 0 means net exporter; GB net_ic > 0 means net importer
    return {
        "timestamp_utc": gb_live.get("updated_utc"),
        "generation_mw": round(float(summary.get("total_generation_mw") or total_gen), 1),
        "load_mw": round(
            float(sys_data.get("gb_demand_mw") or summary.get("total_supply_mw") or total_gen), 1
        ),
        "net_balance_mw": round(-net_ic, 1),
        "pumping_mw": round(pumping_mw, 1),
        "renewable_mw": round(float(summary.get("renewable_mw") or 0.0), 1),
        "renewable_pct": float(summary.get("renewable_pct") or 0.0),
        "low_carbon_mw": round(float(summary.get("low_carbon_mw") or 0.0), 1),
        "low_carbon_pct": float(summary.get("low_carbon_pct") or 0.0),
        "carbon_gco2_kwh": sys_data.get("national_carbon_gco2_kwh"),
        "fuels": fuels,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Fetch live European electricity system telemetry (Phase 1 keyless)"
    )
    parser.add_argument(
        "--pages-base-url",
        default=os.environ.get("PAGES_BASE_URL", "").strip() or None,
        help="Deployed GitHub Pages base URL for per-zone cached fallback",
    )
    args = parser.parse_args(argv)

    now_utc = datetime.now(UTC)
    now_ts = int(now_utc.timestamp())

    if not ZONES_STATIC_PATH.exists() or not BORDERS_STATIC_PATH.exists():
        raise RuntimeError("Run scripts/build_europe_static.py first to generate static Europe files.")

    zones_geo = json.loads(ZONES_STATIC_PATH.read_text(encoding="utf-8"))
    borders_geo = json.loads(BORDERS_STATIC_PATH.read_text(encoding="utf-8"))
    gb_live = load_published_json(None, "data/live.json", GB_LIVE_PATH)
    prev_eu = load_published_json(args.pages_base_url, "data/europe_live.json", OUTPUT_PATH) or {}

    zone_meta = {
        f["properties"]["zone_id"]: f["properties"]
        for f in zones_geo.get("features", [])
        if f.get("properties")
    }
    price_bzns = [zid for zid in zone_meta if zid not in ("GB", "IE-SEM", "CY", "MT")]

    # 1. Fetch synchronous area frequencies
    frequencies = fetch_sync_frequencies(gb_live)
    for k, prev_f in (prev_eu.get("frequencies") or {}).items():
        if k not in frequencies:
            frequencies[k] = prev_f

    # 2. Fetch Energy-Charts spot prices, country generation mixes, and cross-border flows.
    # Prioritize zones/countries missing or oldest in `prev_eu` so Energy-Charts rate limits
    # progressively fill and refresh 100% of Europe across scheduled runs in < 25 seconds.
    prev_zones = prev_eu.get("zones") or {}
    prev_countries = prev_eu.get("countries") or {}

    price_bzns.sort(key=lambda b: str((prev_zones.get(b) or {}).get("price_utc") or ""))
    ordered_power_ccs = sorted(
        POWER_COUNTRIES,
        key=lambda cc: str((prev_countries.get(cc) or {}).get("timestamp_utc") or ""),
    )

    prices: dict[str, dict[str, Any]] = {}
    countries: dict[str, dict[str, Any]] = {}
    cbpf_by_cc: dict[str, dict[str, float]] = {}
    rl_lock = threading.Lock()
    consecutive_failures = 0
    circuit_open = False
    deadline_mono = time.monotonic() + 90.0

    def _safe_ec_fetch(url: str) -> Any | None:
        nonlocal consecutive_failures, circuit_open
        with rl_lock:
            if circuit_open or time.monotonic() >= deadline_mono:
                circuit_open = True
                return None
        # Polite pacing prevents Energy-Charts burst 429s across threads.
        time.sleep(0.18)
        try:
            data = fetch_json(url)
            with rl_lock:
                consecutive_failures = 0
            return data
        except urllib.error.HTTPError as exc:
            if exc.code == 429 or exc.code >= 500:
                with rl_lock:
                    consecutive_failures += 1
                    if consecutive_failures >= 6:
                        circuit_open = True
            return None
        except Exception:
            with rl_lock:
                consecutive_failures += 1
                if consecutive_failures >= 6:
                    circuit_open = True
            return None

    def _fetch_price(bzn: str) -> tuple[str, float | None, str | None]:
        data = _safe_ec_fetch(f"{EC_BASE}/price?bzn={urllib.parse.quote(bzn)}")
        if not isinstance(data, dict):
            return bzn, None, None
        val, iso = parse_ec_price_payload(data, now_ts)
        return bzn, val, iso

    def _fetch_power(cc: str) -> tuple[str, dict[str, Any] | None]:
        data = _safe_ec_fetch(f"{EC_BASE}/public_power?country={cc}")
        if not isinstance(data, dict):
            return cc, None
        return cc, parse_ec_public_power_payload(data, now_ts)

    def _fetch_cbpf(cc: str) -> tuple[str, dict[str, float]]:
        data = _safe_ec_fetch(f"{EC_BASE}/cbpf?country={cc}")
        if not isinstance(data, dict):
            return cc, {}
        return cc, parse_ec_cbpf_payload(cc, data, now_ts)

    # Rotate CBPF hub countries by border staleness / missing coverage so Eastern & Baltic
    # hubs aren't permanently starved behind Western hubs when Energy-Charts rate-limits.
    prev_borders = prev_eu.get("borders") or {}
    cc_missing_borders: dict[str, int] = {}
    for feat in borders_geo.get("features", []):
        props = feat.get("properties") or {}
        bid = props.get("border_id")
        if not bid:
            continue
        has_val = bid in prev_borders and prev_borders[bid].get("mw") is not None
        if not has_val:
            for side in (props.get("from_zone"), props.get("to_zone")):
                cc_key = str(side or "").split("-")[0].lower()
                if cc_key:
                    cc_missing_borders[cc_key] = cc_missing_borders.get(cc_key, 0) + 1
    rot_offset = (now_ts // 900) % max(1, len(CBPF_HUB_COUNTRIES))
    rotated_cbpf = CBPF_HUB_COUNTRIES[rot_offset:] + CBPF_HUB_COUNTRIES[:rot_offset]
    ordered_cbpf_ccs = sorted(
        rotated_cbpf,
        key=lambda cc: (-cc_missing_borders.get(cc, 0), rotated_cbpf.index(cc)),
    )
    with ThreadPoolExecutor(max_workers=2) as pool:
        cbpf_futs = [pool.submit(_fetch_cbpf, cc) for cc in ordered_cbpf_ccs]
        price_futs = [pool.submit(_fetch_price, bzn) for bzn in price_bzns]
        power_futs = [pool.submit(_fetch_power, cc) for cc in ordered_power_ccs]

        for f in cbpf_futs:
            cc, flow_map = f.result()
            if flow_map:
                cbpf_by_cc[cc] = flow_map

        for f in price_futs:
            bzn, val, iso = f.result()
            if val is not None:
                prices[bzn] = {"eur_mwh": val, "timestamp_utc": iso}
            elif bzn in prev_zones and prev_zones[bzn].get("price_eur_mwh") is not None:
                prices[bzn] = {
                    "eur_mwh": prev_zones[bzn]["price_eur_mwh"],
                    "timestamp_utc": prev_zones[bzn].get("price_utc"),
                }

        for f in power_futs:
            cc, parsed = f.result()
            if parsed is not None:
                countries[cc] = parsed
            elif cc in prev_countries:
                countries[cc] = prev_countries[cc]

    # Fold GB from local live.json
    gb_entry = build_gb_europe_entry(gb_live)
    if gb_entry:
        countries["gb"] = gb_entry
    elif "gb" in (prev_eu.get("countries") or {}):
        countries["gb"] = prev_eu["countries"]["gb"]

    # Convert GB imbalance price (GBP/MWh -> approx EUR/MWh @ 1.18) if present for continental comparison
    gb_price_gbp = (gb_live or {}).get("system", {}).get("imbalance_price_gbp_mwh")
    if gb_price_gbp is not None:
        prices["GB"] = {
            "eur_mwh": round(float(gb_price_gbp) * 1.18, 2),
            "gbp_mwh": round(float(gb_price_gbp), 2),
            "timestamp_utc": (gb_live or {}).get("updated_utc"),
            "is_imbalance_price": True,
        }
    elif "GB" in prev_zones and prev_zones["GB"].get("price_eur_mwh") is not None:
        prices["GB"] = {
            "eur_mwh": prev_zones["GB"]["price_eur_mwh"],
            "gbp_mwh": prev_zones["GB"].get("price_gbp_mwh"),
            "timestamp_utc": prev_zones["GB"].get("price_utc"),
            "is_imbalance_price": bool(prev_zones["GB"].get("is_imbalance_price", True)),
        }

    # 3. Assemble per-bidding-zone records combining zone price + parent country fuel mix/carbon
    zones_out: dict[str, dict[str, Any]] = {}
    for zid, meta in zone_meta.items():
        cc = meta["country_code"]
        c_data = countries.get(cc) or {}
        p_data = prices.get(zid) or {}
        zones_out[zid] = {
            "zone_id": zid,
            "country_code": cc,
            "name": meta["name"],
            "sync_area": meta["sync_area"],
            "price_eur_mwh": p_data.get("eur_mwh"),
            "price_gbp_mwh": p_data.get("gbp_mwh"),
            "price_utc": p_data.get("timestamp_utc"),
            "is_imbalance_price": bool(p_data.get("is_imbalance_price", False)),
            "carbon_gco2_kwh": c_data.get("carbon_gco2_kwh"),
            "generation_mw": c_data.get("generation_mw"),
            "load_mw": c_data.get("load_mw"),
            "net_balance_mw": c_data.get("net_balance_mw"),
            "renewable_pct": c_data.get("renewable_pct"),
            "low_carbon_pct": c_data.get("low_carbon_pct"),
            "fuels": c_data.get("fuels") or [],
            "timestamp_utc": c_data.get("timestamp_utc"),
        }

    # 4. Assemble directed cross-border physical flows (`from_cc -> to_cc` positive MW)
    # Also seed GB interconnectors directly from Elexon FUELINST for real-time accuracy!
    gb_ic_by_cc: dict[str, float] = {}
    ic_to_cc = {
        "INTFR": "fr",
        "INTIFA2": "fr",
        "INTELEC": "fr",
        "INTNED": "nl",
        "INTNEM": "be",
        "INTNSL": "no",
        "INTVKL": "dk",
        "INTIRL": "ie",
        "INTEW": "ie",
        "INTGRNL": "ie",
    }
    for ic in ((gb_live or {}).get("fuel_mix") or {}).get("interconnectors") or []:
        cc = ic_to_cc.get(str(ic.get("fuel_type") or "").upper())
        if cc:
            # Positive in GB fuel_mix = import INTO GB (i.e. from_cc -> gb)
            gb_ic_by_cc[cc] = round(gb_ic_by_cc.get(cc, 0.0) + float(ic.get("mw") or 0.0), 1)

    # Enrich Ireland (IE-SEM) net_balance_mw from exact live Elexon GB<->IE cables when Energy-Charts reports 0
    if "IE-SEM" in zones_out and "ie" in gb_ic_by_cc:
        ie_bal = zones_out["IE-SEM"].get("net_balance_mw")
        if ie_bal is None or abs(float(ie_bal)) < 1.0:
            synced_ie = round(gb_ic_by_cc["ie"], 1)
            zones_out["IE-SEM"]["net_balance_mw"] = synced_ie
            if "ie" in countries:
                countries["ie"]["net_balance_mw"] = synced_ie

    # Malta is electrically coupled to IT-Sicily via the 200 MW Ragusa–Maghtab subsea interconnector
    if "MT" in zones_out and "IT-Sicily" in zones_out:
        sic = zones_out["IT-Sicily"]
        if zones_out["MT"].get("price_eur_mwh") is None and sic.get("price_eur_mwh") is not None:
            zones_out["MT"]["price_eur_mwh"] = sic["price_eur_mwh"]
            zones_out["MT"]["price_utc"] = sic.get("price_utc")

    prev_borders = prev_eu.get("borders") or {}
    borders_out: dict[str, float] = {}

    for feat in borders_geo.get("features", []):
        props = feat.get("properties") or {}
        bid = props["id"]
        from_cc = props["from_cc"]
        to_cc = props["to_cc"]

        flow_mw: float | None = None
        if to_cc == "gb" and from_cc in gb_ic_by_cc:
            flow_mw = gb_ic_by_cc[from_cc]
        elif from_cc == "gb" and to_cc in gb_ic_by_cc:
            flow_mw = -gb_ic_by_cc[to_cc]
        else:
            # In cbpf_by_cc[A][B]: positive means B -> A (import into A).
            # So flow from_cc -> to_cc is +cbpf_by_cc[to_cc][from_cc] or -cbpf_by_cc[from_cc][to_cc].
            candidates: list[float] = []
            if to_cc in cbpf_by_cc and from_cc in cbpf_by_cc[to_cc]:
                candidates.append(cbpf_by_cc[to_cc][from_cc])
            if from_cc in cbpf_by_cc and to_cc in cbpf_by_cc[from_cc]:
                candidates.append(-cbpf_by_cc[from_cc][to_cc])
            # Prefer non-zero measurement if one side lags
            nonzero = [v for v in candidates if abs(v) >= 5.0]
            if nonzero:
                flow_mw = round(sum(nonzero) / len(nonzero), 1)
            elif candidates:
                flow_mw = round(candidates[0], 1)

        if flow_mw is not None:
            borders_out[bid] = flow_mw
        elif bid in prev_borders:
            borders_out[bid] = float(prev_borders[bid])

    # Single-border mathematical fallback: Portugal only interconnects with Spain (ES-PT),
    # so if Energy-Charts cbpf is ever rate-limited, -PT.net_balance_mw = exact ES -> PT flow.
    if borders_out.get("ES-PT") is None and "pt" in countries:
        pt_bal = countries["pt"].get("net_balance_mw")
        if pt_bal is not None and abs(float(pt_bal)) >= 5.0:
            borders_out["ES-PT"] = round(-float(pt_bal), 1)

    # 5. Continental summary KPIs
    total_gen_mw = round(sum(float(c.get("generation_mw") or 0.0) for c in countries.values()), 1)
    total_load_mw = round(sum(float(c.get("load_mw") or 0.0) for c in countries.values()), 1)
    total_ren_mw = round(sum(float(c.get("renewable_mw") or 0.0) for c in countries.values()), 1)
    total_lc_mw = round(sum(float(c.get("low_carbon_mw") or 0.0) for c in countries.values()), 1)

    eu_fuel_totals: dict[str, float] = {}
    for c in countries.values():
        for f in c.get("fuels") or []:
            k = f["fuel"]
            eu_fuel_totals[k] = round(eu_fuel_totals.get(k, 0.0) + float(f["mw"] or 0.0), 1)

    gen_denom = total_gen_mw if total_gen_mw > 0 else 1.0
    eu_mix = sorted(
        (
            {"fuel": k, "mw": round(v, 1), "pct": round((v / gen_denom) * 100.0, 1)}
            for k, v in eu_fuel_totals.items()
            if v > 1.0
        ),
        key=lambda r: r["mw"],
        reverse=True,
    )

    valid_prices = [
        (zid, z["price_eur_mwh"])
        for zid, z in zones_out.items()
        if z.get("price_eur_mwh") is not None and zid != "GB"
    ]
    avg_price = (
        round(sum(p for _, p in valid_prices) / len(valid_prices), 1)
        if valid_prices
        else None
    )
    min_price_zone = min(valid_prices, key=lambda kv: kv[1]) if valid_prices else None
    max_price_zone = max(valid_prices, key=lambda kv: kv[1]) if valid_prices else None

    # Weighted European carbon intensity
    co2_num = sum(
        float(c.get("generation_mw") or 0.0) * float(c["carbon_gco2_kwh"])
        for c in countries.values()
        if c.get("carbon_gco2_kwh") is not None
    )
    co2_den = sum(
        float(c.get("generation_mw") or 0.0)
        for c in countries.values()
        if c.get("carbon_gco2_kwh") is not None
    )
    eu_carbon = round(co2_num / co2_den) if co2_den > 0 else None

    payload = {
        "updated_utc": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source_mode": "keyless_energy_charts",
        "frequencies": frequencies,
        "summary": {
            "total_generation_mw": total_gen_mw,
            "total_load_mw": total_load_mw,
            "renewable_mw": total_ren_mw,
            "renewable_pct": round((total_ren_mw / gen_denom) * 100.0, 1),
            "low_carbon_mw": total_lc_mw,
            "low_carbon_pct": round((total_lc_mw / gen_denom) * 100.0, 1),
            "carbon_gco2_kwh": eu_carbon,
            "avg_price_eur_mwh": avg_price,
            "min_price": {"zone": min_price_zone[0], "eur_mwh": min_price_zone[1]}
            if min_price_zone
            else None,
            "max_price": {"zone": max_price_zone[0], "eur_mwh": max_price_zone[1]}
            if max_price_zone
            else None,
            "countries_reporting": len(countries),
            "zones_with_price": len(valid_prices) + (1 if "GB" in prices else 0),
            "active_borders": sum(1 for v in borders_out.values() if abs(v) >= 5.0),
        },
        "generation_mix": eu_mix,
        "countries": countries,
        "zones": zones_out,
        "borders": borders_out,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    tmp = OUTPUT_PATH.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    tmp.replace(OUTPUT_PATH)

    size_kb = OUTPUT_PATH.stat().st_size / 1024
    print(
        f"Wrote {OUTPUT_PATH.relative_to(REPO_ROOT)} ({size_kb:.1f} KB) | "
        f"EU gen {total_gen_mw / 1000:.1f} GW | {len(countries)} countries | "
        f"{payload['summary']['zones_with_price']} zone prices (avg €{avg_price}/MWh) | "
        f"{payload['summary']['active_borders']}/{len(borders_out)} active borders"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
