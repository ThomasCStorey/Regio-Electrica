#!/usr/bin/env python3
"""Offline static data pre-baker for the GB Electricity Grid Map.

Generates pre-baked static files committed once into `site/static/`:
- Milestone 2: `site/static/stations.json` (OSUKED + Elexon BMU ref + UK REPD + manual overrides)
- Milestone 3: `site/static/grid_lines.geojson` (OpenStreetMap ODbL 400 kV, 275 kV,
  HVDC/interconnectors, and under-construction corridors, Douglas-Peucker simplified)

Never run this script inside the scheduled GitHub Actions workflow — heavy dev
packages (`pandas`, `pyproj`, `requests`, `shapely`) belong strictly in offline builds.
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import math
import re
import statistics
import sys
import time
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import pandas as pd
import requests
from pyproj import Transformer
from shapely import transform as shapely_transform, wkt as shapely_wkt
from shapely.geometry import LineString, MultiLineString, MultiPolygon, Point, Polygon, mapping, shape
from shapely.geometry.polygon import orient as shapely_orient
from shapely.ops import linemerge, unary_union

REPO_ROOT = Path(__file__).resolve().parent.parent
OVERRIDES_PATH = REPO_ROOT / "data" / "manual_bmu_overrides.json"
OUTPUT_STATIONS_PATH = REPO_ROOT / "site" / "static" / "stations.json"
OUTPUT_GRID_LINES_PATH = REPO_ROOT / "site" / "static" / "grid_lines.geojson"
OUTPUT_BOUNDARIES_PATH = REPO_ROOT / "site" / "static" / "boundaries.geojson"
OUTPUT_GSPS_PATH = REPO_ROOT / "site" / "static" / "gsps.json"
OUTPUT_SUBTX_132KV_PATH = REPO_ROOT / "site" / "static" / "subtransmission_132kv.geojson"
OUTPUT_PRIMARY_SUBS_PATH = REPO_ROOT / "site" / "static" / "primary_substations.json"
OUTPUT_FLOW_MODEL_PATH = REPO_ROOT / "site" / "static" / "flow_model.json"
OUTPUT_ISLANDS_PATH = REPO_ROOT / "site" / "static" / "island_grids.geojson"
OUTPUT_GSP_REGIONS_PATH = REPO_ROOT / "site" / "static" / "gsp_regions.geojson"

NESO_GSP_REGIONS_ZIP_URL = (
    "https://api.neso.energy/dataset/2810092e-d4b2-472f-b955-d8bea01f9ec0/"
    "resource/5dfab3dd-f192-40ab-b97f-b365a594293c/download/gsp_regions_20260209.zip"
)

NESO_GSP_LOOKUP_CSV_URL = (
    "https://api.neso.energy/dataset/2810092e-d4b2-472f-b955-d8bea01f9ec0/"
    "resource/bbe2cc72-a6c6-46e6-8f4e-48b879467368/download/"
    "gsp_gnode_directconnect_region_lookup.csv"
)
NESO_TRESP_DEMAND_RESOURCE_ID = "d616d330-4829-4f8a-b74b-00a57b41bc20"

OSUKED_BASE = (
    "https://raw.githubusercontent.com/OSUKED/Power-Station-Dictionary/shiro"
)
OSUKED_IDS_URL = f"{OSUKED_BASE}/data/dictionary/ids.csv"
OSUKED_LOCATIONS_URL = (
    f"{OSUKED_BASE}/data/attribute_sources/plant-locations/plant-locations.csv"
)
OSUKED_FUELS_URL = (
    f"{OSUKED_BASE}/data/attribute_sources/bmu-fuel-types/fuel_types.csv"
)
ELEXON_BMU_REF_URL = "https://data.elexon.co.uk/bmrs/api/v1/reference/bmunits/all"
GOV_UK_REPD_CONTENT_API = (
    "https://www.gov.uk/api/content/government/publications/"
    "renewable-energy-planning-database-quarterly-extract"
)
QLEVER_OSM_ENDPOINT = "https://qlever.dev/api/osm-planet"

REQUEST_HEADERS = {
    "User-Agent": "GBGridMapBuilder/0.3 (OSM ODbL static prebake)",
}
REQUEST_TIMEOUT = 45
QLEVER_TIMEOUT = 90

# Bounding box covering Great Britain, Shetland, and UK North Sea offshore wind zones.
GB_LAT_MIN, GB_LAT_MAX = 49.0, 62.0
GB_LON_MIN, GB_LON_MAX = -9.0, 4.0

# Coarse polygon enclosing Great Britain (England, Wales, Scotland + Scottish islands)
# while excluding Ireland, Northern Ireland, and continental Europe for AC lines.
GB_AC_CLIP_POLYGON = Polygon(
    [
        (-6.2, 49.8),
        (-5.6, 51.3),
        (-5.1, 52.8),
        (-4.9, 54.4),
        (-5.45, 54.85),
        (-6.05, 55.25),
        (-7.9, 56.8),
        (-7.6, 58.6),
        (-2.5, 61.1),
        (0.0, 61.1),
        (2.1, 53.0),
        (1.9, 51.45),
        (1.48, 51.12),
        (0.5, 50.6),
        (-2.0, 50.2),
        (-5.8, 49.7),
        (-6.2, 49.8),
    ]
)

# Metadata for the 10 live Elexon cross-border HVDC interconnectors.
# `gb_landfall` / `remote_landfall` are WGS84 (lon, lat) used to orient OSM
# polylines strictly Remote -> GB (so positive MW = import flows forward).
INTERCONNECTOR_SPECS: dict[str, dict[str, Any]] = {
    "INTIFA2": {
        "name": "IFA2 (France)",
        "short_name": "IFA2",
        "capacity_mw": 1000,
        "gb_landfall": (-1.21, 50.81),
        "remote_landfall": (-0.21, 49.28),
        "patterns": [r"\bifa\s*[-]?\s*2\b", r"interconnexion\s+france.*2\b"],
    },
    "INTFR": {
        "name": "IFA (France)",
        "short_name": "IFA",
        "capacity_mw": 2000,
        "gb_landfall": (1.03, 51.10),
        "remote_landfall": (1.76, 50.91),
        "patterns": [r"\bifa\b(?!\s*[-]?\s*2\b)", r"ifa[\s_-]*1\b", r"interconnexion\s+france(?!.*2\b)"],
    },
    "INTELEC": {
        "name": "ElecLink (France)",
        "short_name": "ElecLink",
        "capacity_mw": 1000,
        "gb_landfall": (1.13, 51.09),
        "remote_landfall": (1.81, 50.93),
        "patterns": [r"eleclink"],
    },
    "INTNED": {
        "name": "BritNed (Netherlands)",
        "short_name": "BritNed",
        "capacity_mw": 1000,
        "gb_landfall": (0.71, 51.44),
        "remote_landfall": (4.02, 51.96),
        "patterns": [r"britned"],
    },
    "INTNEM": {
        "name": "Nemo Link (Belgium)",
        "short_name": "Nemo",
        "capacity_mw": 1000,
        "gb_landfall": (1.35, 51.31),
        "remote_landfall": (3.20, 51.33),
        "patterns": [r"nemo\s*link", r"\bnemo\b"],
    },
    "INTNSL": {
        "name": "North Sea Link (Norway)",
        "short_name": "NSL",
        "capacity_mw": 1400,
        "gb_landfall": (-1.53, 55.14),
        "remote_landfall": (6.69, 59.54),
        "patterns": [r"north\s*sea\s*link", r"\bnsl\b"],
    },
    "INTVKL": {
        "name": "Viking Link (Denmark)",
        "short_name": "Viking",
        "capacity_mw": 1400,
        "gb_landfall": (-0.19, 52.94),
        "remote_landfall": (8.83, 55.47),
        "patterns": [r"viking\s*link"],
    },
    "INTIRL": {
        "name": "Moyle (N. Ireland)",
        "short_name": "Moyle",
        "capacity_mw": 500,
        "gb_landfall": (-4.96, 55.07),
        "remote_landfall": (-5.76, 54.84),
        "patterns": [r"moyle"],
    },
    "INTEW": {
        "name": "East–West (Ireland)",
        "short_name": "East–West",
        "capacity_mw": 500,
        "gb_landfall": (-3.07, 53.22),
        "remote_landfall": (-6.12, 53.52),
        "patterns": [r"east[\s\-–]*west", r"\bewic\b"],
    },
    "INTGRNL": {
        "name": "Greenlink (Ireland)",
        "short_name": "Greenlink",
        "capacity_mw": 500,
        "gb_landfall": (-4.98, 51.68),
        "remote_landfall": (-6.97, 52.27),
        "patterns": [r"greenlink"],
    },
}

DOMESTIC_HVDC_PATTERNS: list[tuple[str, str]] = [
    ("Western Link HVDC", r"western\s*(hvdc|bootstrap|link)"),
    ("Caithness–Moray HVDC", r"caithness[\s\-–]*moray"),
    ("Shetland HVDC Link", r"shetland\s*hvdc|kergord|noss\s*head"),
    ("Eastern Green Link", r"eastern\s*green\s*link|egl\s*[1-4]"),
]

# Radial offshore wind farm export cables (often under construction and terminating
# in empty sea without a mapped substation) are excluded from the transmission
# backbone layers so East Coast / North Sea views stay crisp and unambiguous.
OFFSHORE_WIND_EXPORT_PATTERN = re.compile(
    r"export\s*cable|offshore\s*connector|wind\s*farm|\bowf\b|"
    r"east\s*anglia\s*(one|two|three|1|2|3)|hornsea\s*[1-4]|"
    r"norfolk\s*(offshore|vanguard|boreas)|dogger\s*bank|berwick\s*bank|"
    r"sofia\s*wind|sheringham|dudgeon|triton\s*knoll|race\s*bank|moray\s*(east|west)",
    flags=re.IGNORECASE,
)

NESO_DNO_GEOJSON_URL = (
    "https://api.neso.energy/dataset/0e377f16-95e9-4c15-a1fc-49e06a39cfa0/"
    "resource/1c6a7dc0-1b6c-443a-bc67-5f7125649434/download/"
    "gb-dno-license-areas-20240503-as-geojson.geojson"
)

# Official mapping of Elexon/NESO GSP Group letters (_A.._P) to Carbon Intensity API region IDs (1..14).
GSP_GROUP_TO_DNO: dict[str, dict[str, Any]] = {
    "_P": {"region_id": 1, "shortname": "North Scotland", "dnoregion": "Scottish Hydro Electric Power Distribution"},
    "_N": {"region_id": 2, "shortname": "South Scotland", "dnoregion": "SP Distribution"},
    "_G": {"region_id": 3, "shortname": "North West England", "dnoregion": "Electricity North West"},
    "_F": {"region_id": 4, "shortname": "North East England", "dnoregion": "NPG North East"},
    "_M": {"region_id": 5, "shortname": "Yorkshire", "dnoregion": "NPG Yorkshire"},
    "_D": {"region_id": 6, "shortname": "North Wales & Merseyside", "dnoregion": "SP Manweb"},
    "_K": {"region_id": 7, "shortname": "South Wales", "dnoregion": "WPD South Wales"},
    "_E": {"region_id": 8, "shortname": "West Midlands", "dnoregion": "WPD West Midlands"},
    "_B": {"region_id": 9, "shortname": "East Midlands", "dnoregion": "WPD East Midlands"},
    "_A": {"region_id": 10, "shortname": "East England", "dnoregion": "UKPN East"},
    "_L": {"region_id": 11, "shortname": "South West England", "dnoregion": "WPD South West"},
    "_H": {"region_id": 12, "shortname": "South England", "dnoregion": "SSE South"},
    "_C": {"region_id": 13, "shortname": "London", "dnoregion": "UKPN London"},
    "_J": {"region_id": 14, "shortname": "South East England", "dnoregion": "UKPN South East"},
}

# Simplified NESO thermal constraint boundary polylines.
# `tier: "primary"` (B6) is shown prominently; `tier: "secondary"` boundaries
# render much lighter so users can inspect regional pinch points without clutter.
NESO_CONSTRAINT_BOUNDARIES: list[dict[str, Any]] = [
    {
        "id": "B6",
        "tier": "primary",
        "constraint_group": "SCOTEX",
        "name": "B6 — Scotland–England",
        "short_label": "B6",
        "description": "Primary Anglo-Scottish transmission boundary (Torness–Stella West & Strathaven–Harker)",
        "flow_direction": "North → South",
        "label_point": [-2.75, 55.28],
        "coordinates": [
            [-5.25, 54.82],
            [-4.10, 55.02],
            [-3.15, 55.15],
            [-2.20, 55.48],
            [-1.75, 55.82],
        ],
    },
    {
        "id": "B2",
        "tier": "secondary",
        "constraint_group": "SSEN_S",
        "name": "B2 — North Scotland (SSEN South)",
        "short_label": "B2",
        "description": "Highlands & Moray Firth export boundary (Beauly–Keith–Kintore corridor)",
        "flow_direction": "North → South",
        "label_point": [-3.65, 57.15],
        "coordinates": [
            [-5.45, 57.10],
            [-4.40, 57.15],
            [-3.30, 57.18],
            [-2.05, 57.22],
        ],
    },
    {
        "id": "B4",
        "tier": "secondary",
        "constraint_group": "SSE_SP2",
        "name": "B4 — Upper Scotland (SSEN–SPT)",
        "short_label": "B4",
        "description": "North Scotland renewable generation export boundary into the Central Belt",
        "flow_direction": "North → South",
        "label_point": [-3.85, 56.25],
        "coordinates": [
            [-5.60, 56.15],
            [-4.65, 56.20],
            [-3.70, 56.22],
            [-2.85, 56.38],
            [-2.35, 56.60],
        ],
    },
    {
        "id": "B5",
        "tier": "secondary",
        "constraint_group": "NKILGRMO",
        "name": "B5 — West Scotland / Kintyre",
        "short_label": "B5",
        "description": "West Scotland & Argyll transmission transfer boundary",
        "flow_direction": "West → East",
        "label_point": [-4.95, 55.72],
        "coordinates": [
            [-5.35, 56.05],
            [-5.05, 55.72],
            [-4.85, 55.35],
        ],
    },
    {
        "id": "B7",
        "tier": "secondary",
        "constraint_group": "SSHARN3",
        "name": "B7 — Upper North England",
        "short_label": "B7",
        "description": "Cumbria & Tyne southwards transfer boundary (Harker–Stella–Spennymoor)",
        "flow_direction": "North → South",
        "label_point": [-2.25, 54.68],
        "coordinates": [
            [-3.55, 54.65],
            [-2.45, 54.68],
            [-1.35, 54.68],
            [-0.95, 54.58],
        ],
    },
    {
        "id": "B7a",
        "tier": "secondary",
        "constraint_group": "FLOWSTH",
        "name": "B7a — North England",
        "short_label": "B7a",
        "description": "Northern England southwards transfer boundary across Yorkshire & Lancashire",
        "flow_direction": "North → South",
        "label_point": [-1.85, 53.95],
        "coordinates": [
            [-3.25, 53.92],
            [-2.35, 53.95],
            [-1.40, 53.95],
            [-0.45, 53.88],
            [0.05, 53.75],
        ],
    },
    {
        "id": "B8",
        "tier": "secondary",
        "constraint_group": "HARSPNBLY",
        "name": "B8 — North Midlands",
        "short_label": "B8",
        "description": "Midlands–North England boundary across Trent Valley & Peak District",
        "flow_direction": "North → South",
        "label_point": [-1.55, 53.12],
        "coordinates": [
            [-3.15, 53.20],
            [-2.10, 53.15],
            [-1.05, 53.10],
            [0.10, 53.02],
        ],
    },
    {
        "id": "B9",
        "tier": "secondary",
        "constraint_group": "GM_SNOW5A",
        "name": "B9 — North Wales & Mersey",
        "short_label": "B9",
        "description": "North Wales, Dinorwig & Irish Sea interconnector transfer boundary into England",
        "flow_direction": "West → East",
        "label_point": [-2.95, 52.85],
        "coordinates": [
            [-3.18, 53.35],
            [-2.98, 52.88],
            [-2.95, 52.35],
        ],
    },
    {
        "id": "EC5",
        "tier": "secondary",
        "constraint_group": "ESTEX",
        "name": "EC5 — East Coast Export",
        "short_label": "EC5",
        "description": "East Anglia & offshore wind export boundary toward London & the Midlands",
        "flow_direction": "East → West",
        "label_point": [0.35, 52.35],
        "coordinates": [
            [0.25, 52.95],
            [0.30, 52.50],
            [0.40, 52.05],
            [0.65, 51.62],
        ],
    },
    {
        "id": "B14",
        "tier": "secondary",
        "constraint_group": "CANDUNEX",
        "name": "B14 — South East / Kent Export",
        "short_label": "B14",
        "description": "Kent & Channel interconnector export corridor toward London",
        "flow_direction": "East → West",
        "label_point": [0.55, 51.18],
        "coordinates": [
            [0.45, 51.48],
            [0.52, 51.18],
            [0.68, 50.88],
        ],
    },
]

FUEL_NORMALIZATION: dict[str, str] = {
    "WIND": "WIND",
    "WIND ONSHORE": "WIND",
    "WIND OFFSHORE": "WIND",
    "ONSHORE WIND": "WIND",
    "OFFSHORE WIND": "WIND",
    "SOLAR": "SOLAR",
    "SOLAR PHOTOVOLTAICS": "SOLAR",
    "NPSHYD": "NPSHYD",
    "HYDRO": "NPSHYD",
    "LARGE HYDRO": "NPSHYD",
    "SMALL HYDRO": "NPSHYD",
    "NUCLEAR": "NUCLEAR",
    "BIOMASS": "BIOMASS",
    "BIOMASS (DEDICATED)": "BIOMASS",
    "BIOMASS (CO-FIRING)": "BIOMASS",
    "CCGT": "CCGT",
    "GAS": "CCGT",
    "OCGT": "OCGT",
    "COAL": "COAL",
    "OIL": "OIL",
    "PS": "PS",
    "PUMPED STORAGE": "PS",
    "PUMPED STORAGE HYDROELECTRICITY": "PS",
    "BESS": "BESS",
    "BATTERY": "BESS",
    "BATTERY STORAGE": "BESS",
    "STORAGE": "BESS",
    "OTHER": "OTHER",
}


def slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug or "station"


def normalize_name(text: str) -> str:
    cleaned = re.sub(r"\([^)]*\)", "", text.lower())
    cleaned = re.sub(
        r"\b(wind\s*farm|power\s*station|solar\s*farm|solar\s*park|bess|"
        r"battery|energy\s*centre|generating\s*station|extension|phase\s*\d+)\b",
        "",
        cleaned,
    )
    return re.sub(r"[^a-z0-9]+", "", cleaned)


def split_csv_ids(raw: Any) -> list[str]:
    if raw is None or (isinstance(raw, float) and pd.isna(raw)):
        return []
    text = str(raw).strip()
    if not text or text.lower() == "nan":
        return []
    return [part.strip() for part in text.split(",") if part.strip()]


def normalize_fuel(raw: Any, station_name: str = "") -> str:
    if raw is not None and not (isinstance(raw, float) and pd.isna(raw)):
        key = str(raw).strip().upper()
        if key in FUEL_NORMALIZATION:
            return FUEL_NORMALIZATION[key]
        if "WIND" in key:
            return "WIND"
        if "SOLAR" in key:
            return "SOLAR"
        if "NUCLEAR" in key:
            return "NUCLEAR"
        if "BIOMASS" in key or "BIO" in key:
            return "BIOMASS"
        if "PUMP" in key:
            return "PS"
        if "HYDRO" in key:
            return "NPSHYD"
        if "BATT" in key or "BESS" in key:
            return "BESS"
        if "CCGT" in key:
            return "CCGT"
        if "OCGT" in key:
            return "OCGT"
        if "COAL" in key:
            return "COAL"
        if "OIL" in key:
            return "OIL"

    lower_name = station_name.lower()
    if "battery" in lower_name or "bess" in lower_name:
        return "BESS"
    if "wind" in lower_name:
        return "WIND"
    if "solar" in lower_name:
        return "SOLAR"
    if "hydro" in lower_name:
        return "NPSHYD"
    return "OTHER"


def valid_gb_coords(lat: Any, lon: Any) -> tuple[float, float] | None:
    try:
        lat_f = float(lat)
        lon_f = float(lon)
    except (TypeError, ValueError):
        return None
    if pd.isna(lat_f) or pd.isna(lon_f):
        return None
    if GB_LAT_MIN <= lat_f <= GB_LAT_MAX and GB_LON_MIN <= lon_f <= GB_LON_MAX:
        return round(lat_f, 5), round(lon_f, 5)
    return None


def fetch_text(url: str) -> bytes:
    resp = requests.get(url, headers=REQUEST_HEADERS, timeout=REQUEST_TIMEOUT)
    resp.raise_for_status()
    return resp.content


def query_qlever_osm(sparql: str, label: str) -> list[dict[str, Any]]:
    """Run a SPARQL query against QLever OSM Planet (OpenStreetMap ODbL)."""
    headers = {
        **REQUEST_HEADERS,
        "Accept": "application/sparql-results+json",
    }
    last_err: Exception | None = None
    for attempt in range(1, 4):
        try:
            print(f"  Querying QLever OSM ({label}) [attempt {attempt}]...")
            resp = requests.post(
                QLEVER_OSM_ENDPOINT,
                data={"query": sparql},
                headers=headers,
                timeout=QLEVER_TIMEOUT,
            )
            resp.raise_for_status()
            payload = resp.json()
            bindings = payload.get("results", {}).get("bindings", [])
            print(f"    Received {len(bindings)} OSM rows")
            return bindings
        except Exception as exc:
            last_err = exc
            print(f"    QLever attempt failed ({exc})", file=sys.stderr)
            time.sleep(2 * attempt)
    raise RuntimeError(f"QLever OSM query failed for {label}: {last_err}")


def _binding_val(row: dict[str, Any], key: str) -> str:
    cell = row.get(key)
    if not isinstance(cell, dict):
        return ""
    return str(cell.get("value") or "").strip()


def _parse_wkt_lines(wkt_str: str) -> list[LineString]:
    if not wkt_str:
        return []
    try:
        geom = shapely_wkt.loads(wkt_str)
    except Exception:
        return []
    if isinstance(geom, LineString) and len(geom.coords) >= 2:
        return [geom]
    if isinstance(geom, MultiLineString):
        return [ls for ls in geom.geoms if len(ls.coords) >= 2]
    return []


# ---------------------------------------------------------------------------
# Milestone 2: Stations Registry
# ---------------------------------------------------------------------------

def load_osuked() -> tuple[pd.DataFrame, dict[str, tuple[float, float]], dict[str, str]]:
    print("Fetching OSUKED Power Station Dictionary...")
    ids_df = pd.read_csv(io.BytesIO(fetch_text(OSUKED_IDS_URL)), dtype=str)
    locs_df = pd.read_csv(
        io.BytesIO(fetch_text(OSUKED_LOCATIONS_URL)), dtype=str
    )
    fuels_df = pd.read_csv(
        io.BytesIO(fetch_text(OSUKED_FUELS_URL)), encoding="utf-8-sig", dtype=str
    )

    locations: dict[str, tuple[float, float]] = {}
    for _, row in locs_df.iterrows():
        dict_id = str(row.get("dictionary_id", "")).strip()
        if dict_id.endswith(".0"):
            dict_id = dict_id[:-2]
        coords = valid_gb_coords(row.get("latitude"), row.get("longitude"))
        if dict_id and coords:
            locations[dict_id] = coords

    ngc_fuel: dict[str, str] = {}
    for _, row in fuels_df.iterrows():
        ngc_id = str(row.get("ngc_bmu_id", "")).strip().upper()
        fuel = str(row.get("fuel_type", "")).strip().upper()
        if ngc_id and fuel:
            ngc_fuel[ngc_id] = normalize_fuel(fuel)

    print(
        f"  Loaded OSUKED: {len(ids_df)} dictionary rows, "
        f"{len(locations)} locations, {len(ngc_fuel)} BMU fuel tags"
    )
    return ids_df, locations, ngc_fuel


def load_elexon_bmu_ref() -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]]]:
    print("Fetching Elexon BMU reference list...")
    raw = json.loads(fetch_text(ELEXON_BMU_REF_URL).decode("utf-8"))
    by_elexon: dict[str, dict[str, Any]] = {}
    by_ngc: dict[str, dict[str, Any]] = {}

    for item in raw:
        if not isinstance(item, dict):
            continue
        elexon_id = str(item.get("elexonBmUnit") or "").strip().upper()
        ngc_id = str(item.get("nationalGridBmUnit") or "").strip().upper()
        try:
            gen_cap = float(item.get("generationCapacity") or 0.0)
        except (TypeError, ValueError):
            gen_cap = 0.0
        rec = {
            "elexonBmUnit": elexon_id,
            "nationalGridBmUnit": ngc_id,
            "fuelType": item.get("fuelType"),
            "bmUnitType": item.get("bmUnitType"),
            "bmUnitName": item.get("bmUnitName"),
            "generationCapacity": gen_cap,
            "interconnectorId": item.get("interconnectorId"),
            "gspGroupId": str(item.get("gspGroupId") or "").strip().upper(),
        }
        if elexon_id:
            by_elexon[elexon_id] = rec
        if ngc_id and ngc_id not in by_ngc:
            by_ngc[ngc_id] = rec

    print(f"  Loaded Elexon BMU reference: {len(by_elexon)} BMUs")
    return by_elexon, by_ngc


def discover_repd_csv_url() -> str:
    content = json.loads(fetch_text(GOV_UK_REPD_CONTENT_API).decode("utf-8"))
    attachments = content.get("details", {}).get("attachments", [])
    for att in attachments:
        url = str(att.get("url") or "")
        if url.lower().endswith(".csv"):
            return url
    raise RuntimeError("Could not find a CSV attachment in GOV.UK REPD metadata.")


def load_repd(repd_csv_path: str | None) -> tuple[dict[str, dict[str, Any]], dict[str, dict[str, Any]], str]:
    if repd_csv_path:
        source_desc = f"local:{repd_csv_path}"
        raw_bytes = Path(repd_csv_path).read_bytes()
    else:
        url = discover_repd_csv_url()
        source_desc = url
        print(f"Fetching UK REPD CSV ({url.rsplit('/', 1)[-1]})...")
        raw_bytes = fetch_text(url)

    df = None
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            df = pd.read_csv(io.BytesIO(raw_bytes), encoding=enc, low_memory=False)
            break
        except UnicodeDecodeError:
            continue
    if df is None:
        raise RuntimeError("Failed to decode REPD CSV with standard encodings.")

    transformer = Transformer.from_crs("EPSG:27700", "EPSG:4326", always_xy=True)
    by_ref_id: dict[str, dict[str, Any]] = {}
    by_norm_name: dict[str, dict[str, Any]] = {}

    for _, row in df.iterrows():
        ref_id = str(row.get("Ref ID", "")).strip()
        site_name = str(row.get("Site Name", "")).strip()
        tech = str(row.get("Technology Type", "")).strip()
        dev_status = str(
            row.get("Development Status (short)", "") or row.get("Development Status", "")
        ).strip().lower()

        cap_val = row.get("Installed Capacity (MWelec)")
        try:
            cap_mw = float(cap_val) if pd.notna(cap_val) else None
        except (TypeError, ValueError):
            cap_mw = None

        lat, lon = None, None
        x_val, y_val = row.get("X-coordinate"), row.get("Y-coordinate")
        try:
            if pd.notna(x_val) and pd.notna(y_val):
                x_f, y_f = float(x_val), float(y_val)
                if 0 < x_f < 750000 and 0 < y_f < 1300000:
                    lon_t, lat_t = transformer.transform(x_f, y_f)
                    coords = valid_gb_coords(lat_t, lon_t)
                    if coords:
                        lat, lon = coords
        except (TypeError, ValueError):
            pass

        entry = {
            "ref_id": ref_id,
            "name": site_name,
            "fuel": normalize_fuel(tech, site_name),
            "capacity_mw": round(cap_mw, 2) if cap_mw is not None and cap_mw > 0 else None,
            "lat": lat,
            "lon": lon,
            "operational": "operational" in dev_status,
        }

        if ref_id and ref_id.lower() != "nan":
            by_ref_id[ref_id] = entry

        norm = normalize_name(site_name)
        if norm and entry["operational"] and (cap_mw or 0) >= 10:
            prev = by_norm_name.get(norm)
            if prev is None or (entry["capacity_mw"] or 0) > (prev["capacity_mw"] or 0):
                by_norm_name[norm] = entry

    print(
        f"  Loaded REPD: {len(by_ref_id)} indexed rows, "
        f"{len(by_norm_name)} operational >=10 MW sites"
    )
    return by_ref_id, by_norm_name, source_desc


def build_stations(skip_repd: bool = False, repd_csv: str | None = None) -> dict[str, Any]:
    ids_df, osuked_locs, ngc_fuel = load_osuked()
    elexon_by_id, elexon_by_ngc = load_elexon_bmu_ref()

    repd_by_id: dict[str, dict[str, Any]] = {}
    repd_by_name: dict[str, dict[str, Any]] = {}
    repd_source = "skipped"
    if not skip_repd:
        try:
            repd_by_id, repd_by_name, repd_source = load_repd(repd_csv)
        except Exception as exc:
            print(f"Warning: REPD enrichment failed ({exc}); continuing without REPD.", file=sys.stderr)
            repd_source = f"error: {exc}"

    stations: dict[str, dict[str, Any]] = {}
    used_slugs: set[str] = set()

    for _, row in ids_df.iterrows():
        dict_id = str(row.get("dictionary_id", "")).strip()
        name = re.sub(r"[\s\-–/]+$", "", str(row.get("name", "")).strip())
        if not name or name.lower() == "nan":
            continue

        sett_bmus = [b.upper() for b in split_csv_ids(row.get("sett_bmu_id"))]
        ngc_bmus = [b.upper() for b in split_csv_ids(row.get("ngc_bmu_id"))]

        sett_set = set(sett_bmus)
        ngc_set = set(ngc_bmus)
        for bmu in list(sett_set):
            ref = elexon_by_id.get(bmu)
            if ref and ref["nationalGridBmUnit"]:
                ngc_set.add(ref["nationalGridBmUnit"])
        for ngc in list(ngc_set):
            ref = elexon_by_ngc.get(ngc)
            if ref and ref["elexonBmUnit"]:
                sett_set.add(ref["elexonBmUnit"])

        if not sett_set and not ngc_set:
            continue

        if all(
            b.startswith("I_")
            or (elexon_by_id.get(b, {}).get("interconnectorId") is not None)
            for b in sett_set
            if b
        ) and sett_set:
            continue

        repd_match: dict[str, Any] | None = None
        for repd_col in ("new_repd_id", "old_repd_id"):
            for rid in split_csv_ids(row.get(repd_col)):
                if rid in repd_by_id:
                    repd_match = repd_by_id[rid]
                    break
            if repd_match:
                break
        if repd_match is None:
            repd_match = repd_by_name.get(normalize_name(name))

        coords = osuked_locs.get(dict_id)
        if coords is None and repd_match and repd_match["lat"] is not None:
            coords = (repd_match["lat"], repd_match["lon"])
        if coords is None:
            continue

        fuel_weights: dict[str, float] = {}
        for bmu in sett_set:
            ref = elexon_by_id.get(bmu)
            if ref and ref.get("fuelType"):
                f_code = normalize_fuel(ref["fuelType"], name)
                weight = max(1.0, float(ref.get("generationCapacity") or 0.0))
                fuel_weights[f_code] = fuel_weights.get(f_code, 0.0) + weight
        if not fuel_weights:
            for ngc in ngc_set:
                if ngc in ngc_fuel:
                    f_code = ngc_fuel[ngc]
                    fuel_weights[f_code] = fuel_weights.get(f_code, 0.0) + 1.0
        if not fuel_weights and repd_match:
            f_code = repd_match["fuel"]
            fuel_weights[f_code] = 1.0

        fuel = (
            max(fuel_weights.items(), key=lambda kv: kv[1])[0]
            if fuel_weights
            else normalize_fuel(None, name)
        )

        bmu_cap_sum = round(
            sum(
                float(elexon_by_id[b]["generationCapacity"])
                for b in sett_set
                if b in elexon_by_id and elexon_by_id[b]["generationCapacity"] > 0
            ),
            1,
        )
        repd_cap = repd_match["capacity_mw"] if repd_match else None
        capacity_mw = bmu_cap_sum if bmu_cap_sum > 0 else (repd_cap if repd_cap else None)
        if repd_cap and bmu_cap_sum > 0 and repd_cap > bmu_cap_sum * 1.05 and fuel in {"WIND", "SOLAR", "BESS"}:
            capacity_mw = repd_cap

        base_slug = slugify(name)
        station_id = base_slug
        if station_id in used_slugs:
            station_id = f"{base_slug}-{dict_id}"
        used_slugs.add(station_id)

        stations[station_id] = {
            "id": station_id,
            "name": name,
            "fuel": fuel,
            "lat": coords[0],
            "lon": coords[1],
            "capacity_mw": round(capacity_mw, 1) if capacity_mw else None,
            "bmus": sorted(sett_set),
            "ngc_bmus": sorted(ngc_set),
        }

    if OVERRIDES_PATH.exists():
        overrides = json.loads(OVERRIDES_PATH.read_text(encoding="utf-8"))
        override_stations = overrides.get("stations", [])
        for ov in override_stations:
            st_id = str(ov["id"]).strip()
            ov_bmus = {b.upper() for b in ov.get("bmus", [])}
            ov_ngc = {b.upper() for b in ov.get("ngc_bmus", [])}

            for bmu in list(ov_bmus):
                ref = elexon_by_id.get(bmu)
                if ref and ref["nationalGridBmUnit"]:
                    ov_ngc.add(ref["nationalGridBmUnit"])
            for ngc in list(ov_ngc):
                ref = elexon_by_ngc.get(ngc)
                if ref and ref["elexonBmUnit"]:
                    ov_bmus.add(ref["elexonBmUnit"])

            for existing in stations.values():
                if existing["id"] == st_id:
                    continue
                existing["bmus"] = [b for b in existing["bmus"] if b not in ov_bmus]
                existing["ngc_bmus"] = [b for b in existing["ngc_bmus"] if b not in ov_ngc]

            stations[st_id] = {
                "id": st_id,
                "name": ov["name"],
                "fuel": normalize_fuel(ov.get("fuel"), ov["name"]),
                "lat": round(float(ov["lat"]), 5),
                "lon": round(float(ov["lon"]), 5),
                "capacity_mw": round(float(ov["capacity_mw"]), 1)
                if ov.get("capacity_mw") is not None
                else None,
                "bmus": sorted(ov_bmus),
                "ngc_bmus": sorted(ov_ngc),
            }
        print(f"  Applied {len(override_stations)} manual station overrides")

    stations = {
        k: v for k, v in sorted(stations.items()) if v["bmus"] or v["ngc_bmus"]
    }
    bmu_to_station: dict[str, str] = {}
    for st_id, st in stations.items():
        for bmu in st["bmus"]:
            bmu_to_station[bmu] = st_id
        for ngc in st["ngc_bmus"]:
            if ngc not in bmu_to_station:
                bmu_to_station[ngc] = st_id

    # Assign each station its enclosing (or nearest, for offshore wind) DNO region ID (1..14).
    if OUTPUT_BOUNDARIES_PATH.exists():
        try:
            b_geo = json.loads(OUTPUT_BOUNDARIES_PATH.read_text(encoding="utf-8"))
            dno_polys: list[tuple[int, Any]] = [
                (int(f["properties"]["region_id"]), shape(f["geometry"]))
                for f in b_geo.get("features", [])
                if f.get("properties", {}).get("kind") == "dno_region"
            ]
            if dno_polys:
                import numpy as np

                wgs84_to_bng = Transformer.from_crs("EPSG:4326", "EPSG:27700", always_xy=True)

                def _wgs84_to_bng(coords_arr: Any) -> Any:
                    xs, ys = wgs84_to_bng.transform(coords_arr[:, 0], coords_arr[:, 1])
                    return np.column_stack([xs, ys])

                dno_polys_bng = [
                    (rid, shapely_transform(poly, _wgs84_to_bng))
                    for rid, poly in dno_polys
                ]
                for st in stations.values():
                    pt = Point(st["lon"], st["lat"])
                    matched_rid = None
                    for rid, poly in dno_polys:
                        if poly.contains(pt):
                            matched_rid = rid
                            break
                    if matched_rid is None:
                        px, py = wgs84_to_bng.transform(st["lon"], st["lat"])
                        pt_bng = Point(px, py)
                        matched_rid = min(dno_polys_bng, key=lambda item: item[1].distance(pt_bng))[0]
                    st["dno_region_id"] = matched_rid
        except Exception as exc:
            print(f"  Warning: Could not spatially assign station DNO regions ({exc})", file=sys.stderr)

    # Pre-bake BMU -> GSP Group lookup for supplier (2__*) & embedded (E_*, V__*) BMUs
    # so fetch_grid.py can aggregate live 14-DSO demand & embedded exports in stdlib Python.
    bmu_to_gsp: dict[str, str] = {}
    for eid, ref in elexon_by_id.items():
        gsp = ref.get("gspGroupId") or ""
        if gsp in GSP_GROUP_TO_DNO and (
            eid.startswith("2__") or eid.startswith("E_") or eid.startswith("V__")
        ):
            bmu_to_gsp[eid] = gsp

    return {
        "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sources": {
            "osuked": OSUKED_BASE,
            "elexon_bmu_ref": ELEXON_BMU_REF_URL,
            "repd": repd_source,
            "manual_overrides": str(OVERRIDES_PATH.relative_to(REPO_ROOT)).replace("\\", "/"),
        },
        "stats": {
            "station_count": len(stations),
            "bmu_lookup_count": len(bmu_to_station),
            "gsp_bmu_lookup_count": len(bmu_to_gsp),
        },
        "stations": stations,
        "bmu_to_station": dict(sorted(bmu_to_station.items())),
        "bmu_to_gsp": dict(sorted(bmu_to_gsp.items())),
    }


# ---------------------------------------------------------------------------
# Milestone 3: OpenStreetMap 400 kV / 275 kV / HVDC / Under-Construction Lines
# ---------------------------------------------------------------------------

def _parse_max_voltage_kv(raw: Any) -> int | None:
    if not raw:
        return None
    volts = [int(m) for m in re.findall(r"\d+", str(raw))]
    if not volts:
        return None
    max_v = max(volts)
    return max_v // 1000 if max_v >= 1000 else max_v


def _round_coords(coords: Any, decimals: int = 4) -> list[list[float]]:
    out: list[list[float]] = []
    for x, y in coords:
        pt = [round(float(x), decimals), round(float(y), decimals)]
        if not out or out[-1] != pt:
            out.append(pt)
    return out


def _way_to_linestring(elem: dict[str, Any]) -> LineString | None:
    geom = elem.get("geometry")
    if not isinstance(geom, list) or len(geom) < 2:
        return None
    coords = [(float(pt["lon"]), float(pt["lat"])) for pt in geom if "lon" in pt and "lat" in pt]
    if len(coords) < 2:
        return None
    return LineString(coords)


def _match_interconnector_code(name: str, tags: dict[str, Any], line: LineString) -> str | None:
    haystack = " ".join(
        str(tags.get(k) or "")
        for k in ("name", "alt_name", "ref", "description", "operator")
    )
    if name:
        haystack = f"{name} {haystack}"

    for code, spec in INTERCONNECTOR_SPECS.items():
        for pattern in spec["patterns"]:
            if re.search(pattern, haystack, flags=re.IGNORECASE):
                return code

    # Spatial proximity fallback for unnamed HVDC marine cables (e.g. BritNed 450 kV, IFA 270 kV).
    if str(tags.get("frequency") or "") == "0":
        voltage_kv = _parse_max_voltage_kv(tags.get("voltage")) or 0
        mid = line.interpolate(0.5, normalized=True)
        # BritNed subsea segments in Southern North Sea (450 kV DC, often unnamed in OSM)
        if voltage_kv == 450 and 0.6 <= mid.x <= 4.2 and 51.3 <= mid.y <= 52.1:
            return "INTNED"
        # IFA1 subsea segments in Strait of Dover (270 kV DC, often unnamed in OSM)
        if voltage_kv == 270 and 0.9 <= mid.x <= 1.9 and 50.8 <= mid.y <= 51.2:
            return "INTFR"

        p0 = Point(line.coords[0])
        p1 = Point(line.coords[-1])
        for code, spec in INTERCONNECTOR_SPECS.items():
            gb = Point(spec["gb_landfall"])
            rem = Point(spec["remote_landfall"])
            if (
                (p0.distance(gb) < 0.35 and p1.distance(rem) < 1.2)
                or (p1.distance(gb) < 0.35 and p0.distance(rem) < 1.2)
            ):
                return code
    return None


def _match_domestic_hvdc_name(tags: dict[str, Any]) -> str | None:
    haystack = " ".join(
        str(tags.get(k) or "") for k in ("name", "alt_name", "ref", "description")
    )
    for label, pattern in DOMESTIC_HVDC_PATTERNS:
        if re.search(pattern, haystack, flags=re.IGNORECASE):
            return label
    return None


def _orient_line_toward_gb(line: LineString, gb_lonlat: tuple[float, float]) -> LineString:
    """Orient a LineString so its end coordinate is closer to the GB landfall (import = forward)."""
    coords = list(line.coords)
    gb_pt = Point(gb_lonlat)
    d_start = Point(coords[0]).distance(gb_pt)
    d_end = Point(coords[-1]).distance(gb_pt)
    if d_start < d_end:
        coords.reverse()
    return LineString(coords)


def _compute_midpoint_and_bearing(line: LineString) -> tuple[list[float], float]:
    """Return [lon, lat] at the geometric midpoint and forward bearing in degrees (0=N, 90=E)."""
    mid = line.interpolate(0.5, normalized=True)
    p_before = line.interpolate(0.47, normalized=True)
    p_after = line.interpolate(0.53, normalized=True)

    lat_rad = math.radians(mid.y)
    dx = (p_after.x - p_before.x) * math.cos(lat_rad)
    dy = p_after.y - p_before.y
    bearing = (math.degrees(math.atan2(dx, dy)) + 360.0) % 360.0
    return [round(mid.x, 4), round(mid.y, 4)], round(bearing, 1)


def _extract_lines_from_merged(geom: Any, tolerance: float) -> list[LineString]:
    lines: list[LineString] = []
    if isinstance(geom, LineString):
        candidates = [geom]
    elif isinstance(geom, MultiLineString):
        candidates = list(geom.geoms)
    else:
        return lines

    for ls in candidates:
        simp = ls.simplify(tolerance, preserve_topology=True)
        if isinstance(simp, LineString) and len(simp.coords) >= 2 and simp.length >= 0.002:
            lines.append(simp)
    return lines


def _deduplicate_parallel_cables(lines: list[LineString], buffer_deg: float = 0.03) -> list[LineString]:
    """Keep one representative polyline for twin-pole/parallel HVDC cables along the same corridor."""
    ordered = sorted(lines, key=lambda ls: ls.length, reverse=True)
    kept: list[LineString] = []
    for candidate in ordered:
        if any(
            candidate.length <= existing.length * 1.1
            and existing.buffer(buffer_deg).contains(candidate.interpolate(0.5, normalized=True))
            and candidate.distance(existing) < buffer_deg * 0.5
            for existing in kept
        ):
            continue
        kept.append(candidate)
    return kept


def build_grid_lines(tolerance: float = 0.0015) -> dict[str, Any]:
    """Extract and simplify GB 400 kV, 275 kV, HVDC/interconnectors, and construction lines from OSM."""
    print("Building simplified OpenStreetMap (ODbL) transmission grid...")

    # Query 1: UK 400 kV and 275 kV AC transmission lines & cables.
    ac_sparql = """
    PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
    PREFIX geo: <http://www.opengis.net/ont/geosparql#>
    PREFIX osmrel: <https://www.openstreetmap.org/relation/>
    PREFIX ogc: <http://www.opengis.net/rdf#>
    SELECT ?way ?power ?voltage ?freq ?name ?ref ?geom WHERE {
      ?way osmkey:power ?power .
      VALUES ?power { "line" "cable" }
      ?way osmkey:voltage ?voltage .
      FILTER(CONTAINS(?voltage, "400000") || CONTAINS(?voltage, "275000"))
      ?way geo:hasGeometry/geo:asWKT ?geom .
      ?way ogc:sfIntersects osmrel:62149 .
      OPTIONAL { ?way osmkey:frequency ?freq . }
      OPTIONAL { ?way osmkey:name ?name . }
      OPTIONAL { ?way osmkey:ref ?ref . }
    }
    """
    ac_rows = query_qlever_osm(ac_sparql, "GB 400kV & 275kV AC")

    # Query 2: UK under-construction high-voltage lines & HVDC cables.
    construction_sparql = """
    PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
    PREFIX geo: <http://www.opengis.net/ont/geosparql#>
    PREFIX osmrel: <https://www.openstreetmap.org/relation/>
    PREFIX ogc: <http://www.opengis.net/rdf#>
    SELECT ?way ?cpower ?voltage ?freq ?name ?geom WHERE {
      {
        ?way osmkey:construction:power ?cpower .
        VALUES ?cpower { "line" "cable" }
      } UNION {
        ?way osmkey:power "construction" .
        ?way osmkey:construction ?cpower .
        VALUES ?cpower { "line" "cable" }
      }
      ?way geo:hasGeometry/geo:asWKT ?geom .
      ?way ogc:sfIntersects osmrel:62149 .
      OPTIONAL { ?way osmkey:voltage ?voltage . }
      OPTIONAL { ?way osmkey:frequency ?freq . }
      OPTIONAL { ?way osmkey:name ?name . }
    }
    """
    construction_rows = query_qlever_osm(construction_sparql, "GB under-construction corridors")

    # Query 3: HVDC links intersecting UK + full cross-border interconnector spans by name
    # + unnamed 450 kV (BritNed) and 270 kV (IFA) marine DC cables.
    hvdc_sparql = """
    PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
    PREFIX geo: <http://www.opengis.net/ont/geosparql#>
    PREFIX osmrel: <https://www.openstreetmap.org/relation/>
    PREFIX ogc: <http://www.opengis.net/rdf#>
    SELECT ?way ?power ?voltage ?freq ?name ?ref ?relName ?geom WHERE {
      {
        ?way osmkey:power ?power .
        VALUES ?power { "line" "cable" }
        ?way osmkey:frequency "0" .
        ?way ogc:sfIntersects osmrel:62149 .
      } UNION {
        ?way osmkey:power ?power .
        VALUES ?power { "line" "cable" }
        ?way osmkey:frequency "0" .
        ?way osmkey:name ?name .
        FILTER(REGEX(?name, "North Sea Link|Viking Link|BritNed|Nemo|IFA|ElecLink|Moyle|East.?West|Greenlink|Western.*Link|Eastern Green Link|Caithness|Shetland", "i"))
      } UNION {
        ?way osmkey:power "cable" .
        ?way osmkey:frequency "0" .
        ?way osmkey:voltage ?voltage .
        VALUES ?voltage { "450000" "270000" }
      }
      ?way geo:hasGeometry/geo:asWKT ?geom .
      OPTIONAL { ?way osmkey:voltage ?voltage . }
      OPTIONAL { ?way osmkey:frequency ?freq . }
      OPTIONAL { ?way osmkey:name ?name . }
      OPTIONAL { ?way osmkey:ref ?ref . }
    }
    """
    hvdc_rows = query_qlever_osm(hvdc_sparql, "GB HVDC & Interconnectors")

    # Collect AC, construction, domestic HVDC, and cross-border interconnector ways.
    ac_groups: dict[tuple[str, int, str, str], list[LineString]] = {}
    construction_groups: dict[tuple[str, int, str], list[LineString]] = {}
    hvdc_interconnectors: dict[str, list[LineString]] = {code: [] for code in INTERCONNECTOR_SPECS}
    domestic_hvdc_groups: dict[str, list[LineString]] = {}

    seen_ac_ways: set[str] = set()
    for row in ac_rows:
        way_uri = _binding_val(row, "way")
        if way_uri in seen_ac_ways:
            continue
        seen_ac_ways.add(way_uri)

        if _binding_val(row, "freq") == "0":
            continue
        voltage_kv = _parse_max_voltage_kv(_binding_val(row, "voltage")) or 0
        if voltage_kv >= 380:
            layer_class, v_bucket = "400kv", 400
        elif voltage_kv >= 250:
            layer_class, v_bucket = "275kv", 275
        else:
            continue

        name = _binding_val(row, "name")
        ref = _binding_val(row, "ref")
        line_type = "cable" if _binding_val(row, "power") == "cable" else "line"
        if line_type == "cable" and OFFSHORE_WIND_EXPORT_PATTERN.search(name):
            continue
        label = name or ref or f"{v_bucket} kV Transmission"

        for ls in _parse_wkt_lines(_binding_val(row, "geom")):
            if GB_AC_CLIP_POLYGON.intersects(ls):
                ac_groups.setdefault((layer_class, v_bucket, label, line_type), []).append(ls)

    seen_constr_ways: set[str] = set()
    for row in construction_rows:
        way_uri = _binding_val(row, "way")
        if way_uri in seen_constr_ways:
            continue
        seen_constr_ways.add(way_uri)

        name = _binding_val(row, "name")
        if OFFSHORE_WIND_EXPORT_PATTERN.search(name):
            continue
        voltage_kv = _parse_max_voltage_kv(_binding_val(row, "voltage")) or 0
        is_hvdc = _binding_val(row, "freq") == "0"
        if voltage_kv and voltage_kv < 132 and not is_hvdc:
            continue
        if not voltage_kv and not is_hvdc and not any(
            kw in name.lower()
            for kw in ("400", "275", "hvdc", "green link", "sea link", "grid", "beauly", "denny", "neuconnect")
        ):
            continue

        line_type = "cable" if _binding_val(row, "cpower") == "cable" else "line"
        label = name or (
            f"{voltage_kv} kV Corridor (Under Construction)"
            if voltage_kv
            else "Transmission Corridor (Under Construction)"
        )
        for ls in _parse_wkt_lines(_binding_val(row, "geom")):
            if GB_AC_CLIP_POLYGON.buffer(0.3).intersects(ls):
                construction_groups.setdefault((label, voltage_kv, line_type), []).append(ls)

    # Bounding box covering GB + North Sea + English Channel + Irish Sea for HVDC sanity check.
    hvdc_region = Polygon([(-7.5, 48.8), (9.5, 48.8), (9.5, 61.2), (-7.5, 61.2), (-7.5, 48.8)])
    seen_hvdc_ways: set[str] = set()
    for row in hvdc_rows:
        way_uri = _binding_val(row, "way")
        if way_uri in seen_hvdc_ways:
            continue
        seen_hvdc_ways.add(way_uri)

        tags = {
            "name": _binding_val(row, "name"),
            "ref": _binding_val(row, "ref"),
            "frequency": _binding_val(row, "freq"),
            "voltage": _binding_val(row, "voltage"),
        }
        rel_name = _binding_val(row, "relName")
        combined_name = f"{rel_name} {tags['name']}".lower()

        for ls in _parse_wkt_lines(_binding_val(row, "geom")):
            if not hvdc_region.intersects(ls):
                continue

            if (
                "eastern green link" in combined_name
                or re.search(r"\begl\s*[1-4]\b", combined_name)
                or "neuconnect" in combined_name
                or ("sea link" in combined_name and "north sea link" not in combined_name)
            ):
                label = rel_name or tags["name"] or "HVDC Link (Under Construction)"
                v_kv = _parse_max_voltage_kv(tags["voltage"]) or 525
                construction_groups.setdefault((label, v_kv, "cable"), []).append(ls)
                continue

            ic_code = _match_interconnector_code(rel_name, tags, ls)
            if ic_code:
                hvdc_interconnectors[ic_code].append(ls)
                continue

            if not GB_AC_CLIP_POLYGON.buffer(0.4).intersects(ls):
                continue
            dom_name = _match_domestic_hvdc_name(tags) or rel_name or tags["name"] or "GB HVDC Link"
            if OFFSHORE_WIND_EXPORT_PATTERN.search(dom_name):
                continue
            domestic_hvdc_groups.setdefault(dom_name, []).append(ls)

    features: list[dict[str, Any]] = []
    counts = {"400kv": 0, "275kv": 0, "hvdc_domestic": 0, "interconnector": 0, "construction": 0}

    # 1. Emit merged & simplified 400 kV and 275 kV AC features.
    for (layer_class, v_bucket, label, line_type), segs in sorted(ac_groups.items()):
        merged = linemerge(segs) if len(segs) > 1 else segs[0]
        simp_lines = _extract_lines_from_merged(merged, tolerance)
        if not simp_lines:
            continue
        geom_obj: dict[str, Any]
        if len(simp_lines) == 1:
            geom_obj = {"type": "LineString", "coordinates": _round_coords(simp_lines[0].coords)}
        else:
            geom_obj = {
                "type": "MultiLineString",
                "coordinates": [_round_coords(ls.coords) for ls in simp_lines],
            }
        features.append(
            {
                "type": "Feature",
                "geometry": geom_obj,
                "properties": {
                    "layer": layer_class,
                    "voltage_kv": v_bucket,
                    "name": label,
                    "line_type": line_type,
                },
            }
        )
        counts[layer_class] += 1

    # 2. Emit under-construction corridors.
    for (label, v_kv, line_type), segs in sorted(construction_groups.items()):
        merged = linemerge(segs) if len(segs) > 1 else segs[0]
        simp_lines = _extract_lines_from_merged(merged, tolerance)
        if not simp_lines:
            continue
        geom_obj = (
            {"type": "LineString", "coordinates": _round_coords(simp_lines[0].coords)}
            if len(simp_lines) == 1
            else {"type": "MultiLineString", "coordinates": [_round_coords(ls.coords) for ls in simp_lines]}
        )
        features.append(
            {
                "type": "Feature",
                "geometry": geom_obj,
                "properties": {
                    "layer": "construction",
                    "voltage_kv": v_kv or None,
                    "name": label,
                    "line_type": line_type,
                },
            }
        )
        counts["construction"] += 1

    # 3. Emit domestic GB HVDC links oriented North -> South (Scottish wind export direction).
    for label, segs in sorted(domestic_hvdc_groups.items()):
        merged = linemerge(segs) if len(segs) > 1 else segs[0]
        simp_lines = _deduplicate_parallel_cables(
            _extract_lines_from_merged(merged, tolerance), buffer_deg=0.04
        )
        if not simp_lines:
            continue
        oriented_dom = []
        for ls in simp_lines:
            c = list(ls.coords)
            if c[0][1] < c[-1][1]:
                c.reverse()
            oriented_dom.append(LineString(c))
        geom_obj = (
            {"type": "LineString", "coordinates": _round_coords(oriented_dom[0].coords)}
            if len(oriented_dom) == 1
            else {"type": "MultiLineString", "coordinates": [_round_coords(ls.coords) for ls in oriented_dom]}
        )
        features.append(
            {
                "type": "Feature",
                "geometry": geom_obj,
                "properties": {
                    "layer": "hvdc",
                    "hvdc_kind": "domestic",
                    "name": label,
                    "line_type": "cable",
                },
            }
        )
        counts["hvdc_domestic"] += 1

    # 4. Emit the 10 cross-border HVDC interconnectors oriented Remote -> GB (import = forward).
    for code, spec in INTERCONNECTOR_SPECS.items():
        segs = hvdc_interconnectors.get(code, [])
        simp_lines: list[LineString] = []
        source_tag = "osm"
        if segs:
            merged = linemerge(segs) if len(segs) > 1 else segs[0]
            simp_lines = _deduplicate_parallel_cables(
                _extract_lines_from_merged(merged, max(tolerance, 0.002)),
                buffer_deg=0.06,
            )

        # Ensure matched OSM geometry spans at least 50% of the corridor between terminals
        # so short onshore stubs never masquerade as the full interconnector.
        expected_span = Point(spec["gb_landfall"]).distance(Point(spec["remote_landfall"]))
        if simp_lines:
            all_pts = [pt for ls in simp_lines for pt in ls.coords]
            xs = [p[0] for p in all_pts]
            ys = [p[1] for p in all_pts]
            actual_span = math.hypot(max(xs) - min(xs), max(ys) - min(ys))
            if actual_span < expected_span * 0.5:
                print(
                    f"  Warning: OSM segments for {code} spanned only {actual_span:.2f} deg "
                    f"(expected ~{expected_span:.2f} deg); using landfall-to-landfall route.",
                    file=sys.stderr,
                )
                simp_lines = []

        if not simp_lines:
            simp_lines = [LineString([spec["remote_landfall"], spec["gb_landfall"]])]
            source_tag = "landfall_fallback"

        oriented_lines = [
            _orient_line_toward_gb(ls, spec["gb_landfall"]) for ls in simp_lines
        ]
        # Use longest segment for offshore midpoint badge & directional bearing.
        primary_seg = max(oriented_lines, key=lambda ls: ls.length)
        mid_lonlat, bearing_deg = _compute_midpoint_and_bearing(primary_seg)

        geom_obj = (
            {"type": "LineString", "coordinates": _round_coords(oriented_lines[0].coords)}
            if len(oriented_lines) == 1
            else {"type": "MultiLineString", "coordinates": [_round_coords(ls.coords) for ls in oriented_lines]}
        )
        features.append(
            {
                "type": "Feature",
                "geometry": geom_obj,
                "properties": {
                    "layer": "hvdc",
                    "hvdc_kind": "interconnector",
                    "interconnector_code": code,
                    "name": spec["name"],
                    "short_name": spec["short_name"],
                    "capacity_mw": spec["capacity_mw"],
                    "midpoint": mid_lonlat,
                    "import_bearing": bearing_deg,
                    "geometry_source": source_tag,
                },
            }
        )
        counts["interconnector"] += 1

    # 5. Append curated British Isles 90 kV AC subsea interconnectors absent from
    # >= 275 kV / HVDC OSM queries (Isle of Man, Jersey, Guernsey).
    supplemental_subsea_ac = [
        {
            "type": "Feature",
            "geometry": {
                "type": "LineString",
                "coordinates": [
                    [-3.0296, 53.8494],
                    [-3.06, 53.858],
                    [-3.52, 53.958],
                    [-4.02, 54.052],
                    [-4.462, 54.142],
                    [-4.496, 54.151],
                ],
            },
            "properties": {
                "layer": "hvdc",
                "hvdc_kind": "subsea_ac",
                "voltage_kv": 90,
                "capacity_mw": 65,
                "name": "Isle of Man Interconnector",
                "route": "Bispham (Lancashire) ↔ Douglas / Pulrose (Isle of Man)",
                "operator": "Manx Utilities / ENWL",
                "line_type": "cable",
                "note": "104 km 90 kV AC subsea cable (not metered in Elexon BM)",
            },
        },
        {
            "type": "Feature",
            "geometry": {
                "type": "LineString",
                "coordinates": [
                    [-1.48, 49.19],
                    [-1.67, 49.258],
                    [-1.88, 49.23],
                    [-2.025, 49.215],
                    [-2.105, 49.177],
                ],
            },
            "properties": {
                "layer": "hvdc",
                "hvdc_kind": "subsea_ac",
                "voltage_kv": 90,
                "capacity_mw": 290,
                "name": "Normandie 1–3 (France–Jersey)",
                "route": "Cotentin / Normandy (FR) ↔ Jersey",
                "operator": "CIEG / Jersey Electricity / EDF",
                "line_type": "cable",
                "note": "Three 90 kV AC subsea cables supplying ~95% of Jersey electricity",
            },
        },
        {
            "type": "Feature",
            "geometry": {
                "type": "LineString",
                "coordinates": [
                    [-2.105, 49.177],
                    [-2.201, 49.247],
                    [-2.37, 49.36],
                    [-2.531, 49.454],
                    [-2.521, 49.486],
                ],
            },
            "properties": {
                "layer": "hvdc",
                "hvdc_kind": "subsea_ac",
                "voltage_kv": 90,
                "capacity_mw": 60,
                "name": "GJ1 (Jersey–Guernsey)",
                "route": "Grève de Lecq (Jersey) ↔ Vale (Guernsey)",
                "operator": "CIEG / Guernsey Electricity",
                "line_type": "cable",
                "note": "90 kV AC subsea cable linking Guernsey to EDF via Jersey",
            },
        },
    ]
    features.extend(supplemental_subsea_ac)
    counts["subsea_ac"] = len(supplemental_subsea_ac)

    print(
        "  Built OSM grid lines: "
        f"400kV={counts['400kv']}, 275kV={counts['275kv']}, "
        f"domestic HVDC={counts['hvdc_domestic']}, "
        f"interconnectors={counts['interconnector']}, "
        f"construction={counts['construction']}"
    )

    return {
        "type": "FeatureCollection",
        "metadata": {
            "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "license": "OpenStreetMap contributors (ODbL)",
            "simplification_tolerance_deg": tolerance,
            "counts": counts,
        },
        "features": features,
    }


# ---------------------------------------------------------------------------
# Milestone 4: NESO Thermal Constraint Boundaries (`site/static/boundaries.geojson`)
# ---------------------------------------------------------------------------

def _round_geom_coords(obj: Any, decimals: int = 4) -> Any:
    if isinstance(obj, (list, tuple)):
        if obj and isinstance(obj[0], (int, float)):
            return [round(float(obj[0]), decimals), round(float(obj[1]), decimals)]
        return [_round_geom_coords(item, decimals) for item in obj]
    return obj


def _clean_dno_polygon(geom: Any, min_area_deg2: float = 0.0008) -> Polygon | MultiPolygon | None:
    if geom is None or geom.is_empty:
        return None
    if isinstance(geom, Polygon):
        return geom if geom.area >= min_area_deg2 else None
    if isinstance(geom, MultiPolygon):
        kept = [p for p in geom.geoms if p.area >= min_area_deg2]
        if not kept:
            # Always preserve at least the largest polygon if all parts are tiny (e.g. London).
            largest = max(geom.geoms, key=lambda p: p.area)
            kept = [largest]
        return kept[0] if len(kept) == 1 else MultiPolygon(kept)
    return None


def build_boundaries(dno_tolerance: float = 0.012) -> dict[str, Any]:
    """Build NESO constraint boundary polylines (B6, B4, B7a, EC5) and 14 DNO region polygons."""
    features: list[dict[str, Any]] = []
    for b in NESO_CONSTRAINT_BOUNDARIES:
        features.append(
            {
                "type": "Feature",
                "geometry": {
                    "type": "LineString",
                    "coordinates": b["coordinates"],
                },
                "properties": {
                    "kind": "constraint_boundary",
                    "id": b["id"],
                    "tier": b.get("tier", "secondary"),
                    "constraint_group": b["constraint_group"],
                    "name": b["name"],
                    "short_label": b["short_label"],
                    "description": b["description"],
                    "flow_direction": b["flow_direction"],
                    "label_point": b["label_point"],
                },
            }
        )

    # Fetch official NESO 2024 GB DNO Licence Areas GeoJSON (14 regions, EPSG:27700).
    print("Fetching NESO 2024 GB DNO Licence Areas GeoJSON...")
    raw_dno = json.loads(fetch_text(NESO_DNO_GEOJSON_URL).decode("utf-8"))
    transformer = Transformer.from_crs("EPSG:27700", "EPSG:4326", always_xy=True)

    def _osgb_to_wgs84(coords: Any) -> Any:
        xs, ys = transformer.transform(coords[:, 0], coords[:, 1])
        import numpy as np
        return np.column_stack([xs, ys])

    dno_features: list[tuple[int, dict[str, Any]]] = []
    for feat in raw_dno.get("features", []):
        props = feat.get("properties") or {}
        grp = str(props.get("Name") or "").strip().upper()
        meta = GSP_GROUP_TO_DNO.get(grp)
        if not meta:
            continue
        geom = shape(feat["geometry"])
        if not geom.is_valid:
            geom = geom.buffer(0)
        wgs84 = shapely_transform(geom, _osgb_to_wgs84)
        simplified = wgs84.simplify(dno_tolerance, preserve_topology=True)
        cleaned = _clean_dno_polygon(simplified)
        if cleaned is None:
            continue

        if isinstance(cleaned, Polygon):
            cleaned = shapely_orient(cleaned, sign=1.0)
        elif isinstance(cleaned, MultiPolygon):
            cleaned = MultiPolygon([shapely_orient(p, sign=1.0) for p in cleaned.geoms])
        geom_dict = mapping(cleaned)
        geom_dict["coordinates"] = _round_geom_coords(geom_dict["coordinates"], 4)
        dno_features.append(
            (
                meta["region_id"],
                {
                    "type": "Feature",
                    "geometry": geom_dict,
                    "properties": {
                        "kind": "dno_region",
                        "region_id": meta["region_id"],
                        "gsp_group": grp,
                        "shortname": meta["shortname"],
                        "dnoregion": props.get("DNO_Full") or meta["dnoregion"],
                        "dno_short": props.get("DNO") or "",
                    },
                },
            )
        )

    dno_features.sort(key=lambda item: item[0])
    features.extend(f for _, f in dno_features)
    dno_count = len(dno_features)
    print(f"  Built {len(NESO_CONSTRAINT_BOUNDARIES)} constraint boundaries + {dno_count} DNO polygons")

    return {
        "type": "FeatureCollection",
        "metadata": {
            "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "sources": "NESO Open Data (Constraint Boundary Definitions & GB DNO Licence Areas 2024)",
            "boundary_count": len(NESO_CONSTRAINT_BOUNDARIES),
            "dno_region_count": dno_count,
        },
        "features": features,
    }


# ---------------------------------------------------------------------------
# Grid Supply Points (GSPs), 132 kV Sub-Transmission & DC Power-Flow Graph
# ---------------------------------------------------------------------------

def build_gsps() -> dict[str, Any]:
    """Pre-bake ~320 GB Grid Supply Points with exact coordinates & NESO tRESP demand weights."""
    print("Fetching NESO GSP substation lookup CSV...")
    raw_csv = fetch_text(NESO_GSP_LOOKUP_CSV_URL).decode("utf-8-sig", errors="replace")
    rows = list(csv.DictReader(io.StringIO(raw_csv)))

    # Fetch 2026 annual GWh demand per GSP from NESO tRESP Demand Pathways.
    tresp_gwh_by_code: dict[str, float] = {}
    try:
        print("Fetching NESO 2026 tRESP per-GSP demand weights...")
        sql = (
            'SELECT "tRESP_GSP_area", SUM("Value") AS total_gwh '
            f'FROM "{NESO_TRESP_DEMAND_RESOURCE_ID}" '
            'WHERE "Year" = 2026 AND "Pathway" = \'tRESP - HT\' AND "Unit" = \'GWh\' '
            'GROUP BY "tRESP_GSP_area"'
        )
        url = (
            "https://api.neso.energy/api/3/action/datastore_search_sql?"
            + urllib.parse.urlencode({"sql": sql})
        )
        tresp_raw = json.loads(fetch_text(url).decode("utf-8"))
        for rec in tresp_raw.get("result", {}).get("records", []):
            area = str(rec.get("tRESP_GSP_area") or "").strip()
            gwh = float(rec.get("total_gwh") or 0.0)
            if "@" not in area or gwh <= 0:
                continue
            codes_part = area.split("@", 1)[1]
            codes = [c.strip().upper() for c in codes_part.split("|") if c.strip()]
            if not codes:
                continue
            share_each = gwh / len(codes)
            for code in codes:
                tresp_gwh_by_code[code] = tresp_gwh_by_code.get(code, 0.0) + share_each
        print(f"  Loaded tRESP demand weights for {len(tresp_gwh_by_code)} GSP codes")
    except Exception as exc:
        print(f"  Warning: tRESP per-GSP demand fetch failed ({exc}); using uniform weights.", file=sys.stderr)

    gsps_by_id: dict[str, dict[str, Any]] = {}
    for row in rows:
        gsp_code = str(row.get("gsp_name") or "").strip().upper()
        if not gsp_code:
            continue
        pes = str(row.get("pes_name") or "").strip().upper()
        dno_meta = GSP_GROUP_TO_DNO.get(pes)
        if not dno_meta:
            continue
        coords = valid_gb_coords(row.get("gsp_lat"), row.get("gsp_lon"))
        if not coords:
            continue
        human_name = str(row.get("region_name") or gsp_code).strip()
        if gsp_code in gsps_by_id:
            continue

        # Match exact GSP code, base prefix, or 4-letter stem (e.g. COWL_1 -> COWL, ABNE_P -> ABNE)
        gwh_weight = tresp_gwh_by_code.get(gsp_code)
        if gwh_weight is None:
            prefix = gsp_code.split("_")[0]
            gwh_weight = tresp_gwh_by_code.get(prefix)
        if gwh_weight is None:
            prefix = gsp_code.split("_")[0]
            prefix_matches = [
                v for k, v in tresp_gwh_by_code.items()
                if k == prefix or k.startswith(prefix + "_") or (len(prefix) >= 4 and k[:4] == prefix[:4])
            ]
            if prefix_matches:
                gwh_weight = sum(prefix_matches) / len(prefix_matches)

        gsps_by_id[gsp_code] = {
            "id": gsp_code,
            "name": human_name,
            "gsp_group": pes,
            "dno_region_id": dno_meta["region_id"],
            "dno_name": dno_meta["shortname"],
            "lat": coords[0],
            "lon": coords[1],
            "tresp_gwh": round(gwh_weight, 2) if gwh_weight is not None else None,
            "weight_in_dso": 0.0,
        }

    # Normalize demand weights inside each of the 14 DSO licence areas (sum == 1.0 per DSO).
    by_dso: dict[int, list[dict[str, Any]]] = {}
    for gsp in gsps_by_id.values():
        by_dso.setdefault(gsp["dno_region_id"], []).append(gsp)

    for rid, members in by_dso.items():
        known = [m["tresp_gwh"] for m in members if m["tresp_gwh"] is not None and m["tresp_gwh"] > 0]
        fallback_val = statistics.median(known) if known else 50.0
        raw_weights = [
            (m["tresp_gwh"] if (m["tresp_gwh"] is not None and m["tresp_gwh"] > 0) else fallback_val)
            for m in members
        ]
        total_w = sum(raw_weights) or 1.0
        for m, rw in zip(members, raw_weights):
            m["weight_in_dso"] = round(rw / total_w, 6)

    gsp_list = sorted(gsps_by_id.values(), key=lambda g: (g["dno_region_id"], g["id"]))
    print(f"  Built {len(gsp_list)} Grid Supply Points across {len(by_dso)} DSO areas")
    return {
        "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sources": {
            "neso_gsp_lookup": NESO_GSP_LOOKUP_CSV_URL,
            "neso_tresp_demand": NESO_TRESP_DEMAND_RESOURCE_ID,
        },
        "gsp_count": len(gsp_list),
        "gsps": gsp_list,
    }


def build_subtransmission_132kv(tolerance: float = 0.002) -> dict[str, Any]:
    """Pre-bake simplified OpenStreetMap (ODbL) GB 132 kV lines (Scottish transmission + E&W DSO)."""
    print("Building simplified OpenStreetMap (ODbL) 132 kV sub-transmission network...")
    sparql = """
    PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
    PREFIX geo: <http://www.opengis.net/ont/geosparql#>
    PREFIX osmrel: <https://www.openstreetmap.org/relation/>
    PREFIX ogc: <http://www.opengis.net/rdf#>
    SELECT ?way ?power ?voltage ?name ?ref ?geom WHERE {
      ?way osmkey:power ?power .
      VALUES ?power { "line" "cable" }
      ?way osmkey:voltage ?voltage .
      FILTER(CONTAINS(?voltage, "132000"))
      ?way geo:hasGeometry/geo:asWKT ?geom .
      ?way ogc:sfIntersects osmrel:62149 .
      OPTIONAL { ?way osmkey:name ?name . }
      OPTIONAL { ?way osmkey:ref ?ref . }
    }
    """
    rows = query_qlever_osm(sparql, "GB 132kV lines & cables")
    scotland_poly = None
    if OUTPUT_BOUNDARIES_PATH.exists():
        try:
            b_geo = json.loads(OUTPUT_BOUNDARIES_PATH.read_text(encoding="utf-8"))
            scot_parts = [
                shape(f["geometry"])
                for f in b_geo.get("features", [])
                if f.get("properties", {}).get("kind") == "dno_region"
                and int(f["properties"].get("region_id") or 0) in (1, 2)
            ]
            if scot_parts:
                scotland_poly = unary_union(scot_parts).buffer(0.02)
        except Exception:
            scotland_poly = None
    groups: dict[tuple[str, bool], list[LineString]] = {}
    seen: set[str] = set()

    for row in rows:
        way_uri = _binding_val(row, "way")
        if way_uri in seen:
            continue
        seen.add(way_uri)

        v_str = _binding_val(row, "voltage")
        if "400000" in v_str or "275000" in v_str:
            continue
        name = _binding_val(row, "name") or _binding_val(row, "ref") or "132 kV Circuit"
        if OFFSHORE_WIND_EXPORT_PATTERN.search(name):
            continue

        for ls in _parse_wkt_lines(_binding_val(row, "geom")):
            if not GB_AC_CLIP_POLYGON.intersects(ls):
                continue
            mid = ls.interpolate(0.5, normalized=True)
            is_scotland = bool(scotland_poly.contains(mid)) if scotland_poly is not None else (mid.y >= 55.05)
            groups.setdefault((name, is_scotland), []).append(ls)

    features: list[dict[str, Any]] = []
    for (label, is_scotland), segs in sorted(groups.items()):
        merged = linemerge(segs) if len(segs) > 1 else segs[0]
        simp_lines = _extract_lines_from_merged(merged, tolerance)
        if not simp_lines:
            continue
        geom_obj: dict[str, Any] = (
            {"type": "LineString", "coordinates": _round_coords(simp_lines[0].coords, 4)}
            if len(simp_lines) == 1
            else {
                "type": "MultiLineString",
                "coordinates": [_round_coords(ls.coords, 4) for ls in simp_lines],
            }
        )
        features.append(
            {
                "type": "Feature",
                "geometry": geom_obj,
                "properties": {
                    "layer": "132kv",
                    "voltage_kv": 132,
                    "name": label,
                    "role": "transmission_scotland" if is_scotland else "dso_subtransmission",
                },
            }
        )

    print(f"  Built {len(features)} simplified 132 kV features")
    return {
        "type": "FeatureCollection",
        "metadata": {
            "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "license": "OpenStreetMap contributors (ODbL)",
            "simplification_tolerance_deg": tolerance,
            "feature_count": len(features),
        },
        "features": features,
    }


def build_flow_model() -> dict[str, Any]:
    """Build a compact GB transmission electrical graph (`site/static/flow_model.json`)
    from pre-baked grid_lines.geojson, stations.json, and gsps.json so `fetch_grid.py`
    can run a pure-stdlib DC power flow (B * theta = P) in ~10 ms.

    Instead of storing re-simplified duplicate polylines, each `grid_lines.geojson`
    LineString part `(feat_idx, part_idx)` is mapped directly to `(edge_id, sign, share)`
    so the frontend animates flows along the exact vertex-for-vertex OSM line geometry.
    """
    print("Building GB transmission DC power-flow graph...")
    if not OUTPUT_GRID_LINES_PATH.exists():
        raise RuntimeError("Run --only-grid before building flow_model.json")
    if not OUTPUT_STATIONS_PATH.exists():
        raise RuntimeError("Run --only-stations before building flow_model.json")
    if not OUTPUT_GSPS_PATH.exists():
        raise RuntimeError("Run --only-gsps before building flow_model.json")

    grid_geo = json.loads(OUTPUT_GRID_LINES_PATH.read_text(encoding="utf-8"))
    stations_reg = json.loads(OUTPUT_STATIONS_PATH.read_text(encoding="utf-8"))
    gsps_reg = json.loads(OUTPUT_GSPS_PATH.read_text(encoding="utf-8"))

    # Collect every AC (400 kV, 275 kV) and domestic HVDC LineString part with its
    # exact `(feat_idx, part_idx)` address inside `grid_lines.geojson`.
    raw_parts: list[dict[str, Any]] = []
    for fi, feat in enumerate(grid_geo.get("features", [])):
        props = feat.get("properties") or {}
        layer = props.get("layer")
        if layer == "400kv":
            kv = 400
        elif layer == "275kv":
            kv = 275
        elif layer == "hvdc" and props.get("hvdc_kind") == "domestic":
            kv = 500
        else:
            continue
        geom = feat.get("geometry") or {}
        name = str(props.get("name") or f"{kv} kV Corridor")
        if geom.get("type") == "LineString":
            coord_lists = [geom["coordinates"]]
        elif geom.get("type") == "MultiLineString":
            coord_lists = geom["coordinates"]
        else:
            continue
        for pi, cl in enumerate(coord_lists):
            if len(cl) >= 2:
                ls = LineString(cl)
                if ls.length >= 0.005:  # Skip < ~500m substation yard busbar stubs
                    raw_parts.append(
                        {
                            "fi": fi,
                            "pi": pi,
                            "ls": ls,
                            "kv": kv,
                            "name": name,
                        }
                    )

    # Cluster line endpoints within ~0.065 deg (~6 km) into Supergrid substation buses.
    cluster_radius = 0.065
    buses: list[list[float]] = []  # [lon, lat]
    bus_counts: list[int] = []

    def get_or_add_bus(lon: float, lat: float) -> int:
        best_idx = -1
        best_d = cluster_radius
        for idx, (bx, by) in enumerate(buses):
            d = math.hypot((lon - bx) * 0.62, lat - by)
            if d < best_d:
                best_d = d
                best_idx = idx
        if best_idx >= 0:
            n = bus_counts[best_idx]
            buses[best_idx][0] = (buses[best_idx][0] * n + lon) / (n + 1)
            buses[best_idx][1] = (buses[best_idx][1] * n + lat) / (n + 1)
            bus_counts[best_idx] = n + 1
            return best_idx
        buses.append([lon, lat])
        bus_counts.append(1)
        return len(buses) - 1

    # Pass 1: Aggregate all inter-bus segments into electrical edges `(u, v)`.
    edge_map: dict[tuple[int, int], dict[str, Any]] = {}
    inter_bus_parts: list[dict[str, Any]] = []
    intra_bus_parts: list[dict[str, Any]] = []

    for part in raw_parts:
        ls = part["ls"]
        kv = part["kv"]
        p0, p1 = ls.coords[0], ls.coords[-1]
        u = get_or_add_bus(p0[0], p0[1])
        v = get_or_add_bus(p1[0], p1[1])
        if u == v:
            part["bus"] = u
            intra_bus_parts.append(part)
            continue

        sign = 1
        if u > v:
            u, v = v, u
            sign = -1

        length_deg = max(0.02, ls.length)
        v_factor = 1.6 if kv >= 500 else (1.0 if kv >= 380 else 0.48)
        b_val = v_factor / length_deg

        key = (u, v)
        existing = edge_map.get(key)
        if existing is None:
            edge_map[key] = {
                "u": u,
                "v": v,
                "b": b_val,
                "kv": kv,
                "name": part["name"],
                "best_len": ls.length,
            }
        else:
            existing["b"] += b_val
            if kv > existing["kv"] or (kv == existing["kv"] and ls.length > existing["best_len"]):
                existing["kv"] = kv
                existing["name"] = part["name"]
                existing["best_len"] = ls.length

        part["edge_key"] = key
        part["sign"] = sign
        part["b"] = b_val
        inter_bus_parts.append(part)

    # Ensure graph connectivity across GB by bridging disconnected components
    # to their closest bus in the main component (e.g. unmapped substation busbars).
    n_buses = len(buses)
    adj: dict[int, set[int]] = {i: set() for i in range(n_buses)}
    for (u, v) in edge_map:
        adj[u].add(v)
        adj[v].add(u)

    def get_components() -> list[set[int]]:
        visited: set[int] = set()
        comps: list[set[int]] = []
        for i in range(n_buses):
            if i in visited or not adj[i]:
                continue
            stack = [i]
            comp: set[int] = set()
            while stack:
                curr = stack.pop()
                if curr in visited:
                    continue
                visited.add(curr)
                comp.add(curr)
                stack.extend(adj[curr] - visited)
            comps.append(comp)
        comps.sort(key=len, reverse=True)
        return comps

    comps = get_components()
    if len(comps) > 1:
        main_comp = set(comps[0])
        for comp in comps[1:]:
            best_pair = None
            best_dist = 1e9
            for a in comp:
                ax, ay = buses[a]
                for b_node in main_comp:
                    bx, by = buses[b_node]
                    d = math.hypot((ax - bx) * 0.62, ay - by)
                    if d < best_dist:
                        best_dist = d
                        best_pair = (a, b_node)
            if best_pair and best_dist <= 0.75:
                u, v = min(best_pair), max(best_pair)
                edge_map[(u, v)] = {
                    "u": u,
                    "v": v,
                    "b": 0.6 / max(0.03, best_dist),
                    "kv": 275,
                    "name": "Substation Intertie",
                    "best_len": best_dist,
                    "virtual": True,
                }
                adj[u].add(v)
                adj[v].add(u)
                main_comp |= comp

    # Compact bus indexing to only buses in the final largest connected component.
    final_comps = get_components()
    active_bus_set = final_comps[0] if final_comps else set()
    old_to_new = {old_i: new_i for new_i, old_i in enumerate(sorted(active_bus_set))}
    compact_buses = [
        [round(buses[old_i][0], 4), round(buses[old_i][1], 4)]
        for old_i in sorted(active_bus_set)
    ]

    compact_edges: list[dict[str, Any]] = []
    edge_key_to_id: dict[tuple[int, int], int] = {}
    incident_real_edges: dict[int, list[tuple[int, int, int]]] = {}  # old_bus -> [(edge_id, old_u, old_v)]

    for (u, v), e in sorted(edge_map.items()):
        if u not in old_to_new or v not in old_to_new:
            continue
        eid = len(compact_edges)
        edge_key_to_id[(u, v)] = eid
        is_virtual = bool(e.get("virtual", False))
        compact_edges.append(
            {
                "id": eid,
                "u": old_to_new[u],
                "v": old_to_new[v],
                "b": round(e["b"], 3),
                "kv": e["kv"],
                "name": e["name"],
                "virtual": is_virtual,
            }
        )
        if not is_virtual:
            incident_real_edges.setdefault(u, []).append((eid, u, v))
            incident_real_edges.setdefault(v, []).append((eid, u, v))

    # Pass 2: Build compact direct segment mapping `[fi, pi, edge_id, sign, share]`
    # referencing the exact geometry inside `grid_lines.geojson`.
    segments: list[list[Any]] = []
    for part in inter_bus_parts:
        key = part["edge_key"]
        eid = edge_key_to_id.get(key)
        if eid is None:
            continue
        total_b = edge_map[key]["b"] or part["b"]
        share = round(min(1.0, max(0.05, part["b"] / total_b)), 3)
        segments.append([part["fi"], part["pi"], eid, part["sign"], share])

    # For shorter segments whose endpoints both landed in the same bus cluster,
    # inherit the most collinear incident real edge at that bus so corridors stay continuous.
    for part in intra_bus_parts:
        old_b = part["bus"]
        candidates = incident_real_edges.get(old_b) or []
        if not candidates:
            continue
        ls = part["ls"]
        p0, p1 = ls.coords[0], ls.coords[-1]
        dx = (p1[0] - p0[0]) * 0.62
        dy = p1[1] - p0[1]
        norm = math.hypot(dx, dy)
        if norm < 1e-6:
            continue
        ux, uy = dx / norm, dy / norm

        best_eid = None
        best_sign = 1
        best_dot = -1.0
        for eid, eu, ev in candidates:
            edx = (buses[ev][0] - buses[eu][0]) * 0.62
            edy = buses[ev][1] - buses[eu][1]
            enorm = math.hypot(edx, edy)
            if enorm < 1e-6:
                continue
            dot = (ux * edx + uy * edy) / enorm
            if abs(dot) > best_dot:
                best_dot = abs(dot)
                best_eid = eid
                best_sign = 1 if dot >= 0 else -1

        if best_eid is not None and best_dot >= 0.45:
            segments.append([part["fi"], part["pi"], best_eid, best_sign, 1.0])

    def nearest_bus(lon: float, lat: float) -> int:
        best_i = 0
        best_d = 1e9
        for i, (bx, by) in enumerate(compact_buses):
            d = math.hypot((lon - bx) * 0.62, lat - by)
            if d < best_d:
                best_d = d
                best_i = i
        return best_i

    # Slack bus near central Midlands (Ratcliffe / Staythorpe ~ [-1.25, 52.85]).
    slack_bus = nearest_bus(-1.25, 52.85)

    station_bus = {
        st_id: nearest_bus(st["lon"], st["lat"])
        for st_id, st in stations_reg.get("stations", {}).items()
    }
    gsp_bus = {
        g["id"]: nearest_bus(g["lon"], g["lat"])
        for g in gsps_reg.get("gsps", [])
    }
    ic_bus = {
        code: nearest_bus(spec["gb_landfall"][0], spec["gb_landfall"][1])
        for code, spec in INTERCONNECTOR_SPECS.items()
    }

    print(
        f"  Built DC flow graph: {len(compact_buses)} buses, "
        f"{len(compact_edges)} corridors, {len(segments)} mapped grid line segments (slack bus #{slack_bus})"
    )
    return {
        "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "slack_bus": slack_bus,
        "buses": compact_buses,
        "edges": compact_edges,
        "segments": segments,
        "station_bus": station_bus,
        "gsp_bus": gsp_bus,
        "ic_bus": ic_bus,
    }


PRIVATE_SUBSTATION_PATTERN = re.compile(
    r"\b(wind\s*farm|windfarm|solar|photovoltaic|pv\s+farm|battery|bess|energy\s+storage|"
    r"hydro|biogas|landfill|anaerobic|biomass|generating|generation|power\s+station|"
    r"traction|railway|network\s+rail|feeder\s+station|steelworks|refinery|data\s+cent|"
    r"quarry|colliery|mine|port\s+of|airport)\b",
    re.IGNORECASE,
)


def _normalize_dso_operator(raw_op: str, fallback_op: str) -> str:
    text = (raw_op or "").strip()
    low = text.lower()
    if not low:
        return fallback_op
    if "uk power networks" in low or "ukpn" in low or "epn" in low or "lpn" in low or "spn" in low:
        return "UK Power Networks"
    if "national grid electricity distribution" in low or "western power" in low or "nged" in low or "wpd" in low:
        return "NGED"
    if "northern powergrid" in low or "npg" in low:
        return "Northern Powergrid"
    if "scottishpower" in low or "scottish power" in low or "sp energy" in low or "spen" in low or "manweb" in low:
        return "SP Energy Networks"
    if "scottish and southern" in low or "ssen" in low or "sse" in low or "hydro" in low:
        return "SSEN"
    if "electricity north west" in low or "enwl" in low:
        return "Electricity North West"
    return text[:42]


def _format_voltage_label(voltages_v: list[int], max_kv: int) -> str:
    kvs = sorted({v // 1000 for v in voltages_v if v >= 6000 and v <= 150000}, reverse=True)
    if not kvs:
        return f"{max_kv} kV"
    return "/".join(str(k) for k in kvs[:3]) + " kV"


def build_primary_substations() -> dict[str, Any]:
    """Pre-bake cleaned OpenStreetMap (ODbL) GB 132 kV Bulk Supply Points (BSPs)
    and 66 kV / 33 kV Primary Substations (`site/static/primary_substations.json`).
    """
    print("Building OpenStreetMap (ODbL) GB BSP & Primary Substations...")
    if not OUTPUT_GSPS_PATH.exists():
        raise RuntimeError("Run --only-gsps before building primary_substations.json")

    gsps_reg = json.loads(OUTPUT_GSPS_PATH.read_text(encoding="utf-8"))
    gsps_list = gsps_reg.get("gsps", [])

    # Load DNO polygons & official operator names from boundaries.geojson when present.
    dno_polys: list[tuple[int, str, Any]] = []
    dno_op_by_id: dict[int, str] = {}
    if OUTPUT_BOUNDARIES_PATH.exists():
        b_geo = json.loads(OUTPUT_BOUNDARIES_PATH.read_text(encoding="utf-8"))
        for feat in b_geo.get("features", []):
            props = feat.get("properties") or {}
            if props.get("kind") != "dno_region":
                continue
            rid = int(props.get("region_id") or 0)
            dno_short = str(props.get("dno_short") or props.get("dnoregion") or "DSO")
            dno_op_by_id[rid] = _normalize_dso_operator(dno_short, dno_short)
            try:
                dno_polys.append((rid, dno_op_by_id[rid], shape(feat["geometry"])))
            except Exception:
                continue

    sparql = """
    PREFIX osmkey: <https://www.openstreetmap.org/wiki/Key:>
    PREFIX geo: <http://www.opengis.net/ont/geosparql#>
    PREFIX osmrel: <https://www.openstreetmap.org/relation/>
    PREFIX ogc: <http://www.opengis.net/rdf#>
    SELECT ?elem ?name ?operator ?voltage ?substation ?geom WHERE {
      ?elem osmkey:power "substation" ;
            osmkey:voltage ?voltage ;
            geo:hasGeometry/geo:asWKT ?geom ;
            ogc:sfIntersects osmrel:62149 .
      FILTER(CONTAINS(?voltage, "132000") || CONTAINS(?voltage, "66000") || CONTAINS(?voltage, "33000"))
      OPTIONAL { ?elem osmkey:name ?name . }
      OPTIONAL { ?elem osmkey:operator ?operator . }
      OPTIONAL { ?elem osmkey:substation ?substation . }
    }
    """
    rows = query_qlever_osm(sparql, "GB 132/66/33 kV substations")

    candidates: list[dict[str, Any]] = []
    seen_uris: set[str] = set()
    for row in rows:
        uri = _binding_val(row, "elem")
        if not uri or uri in seen_uris:
            continue
        seen_uris.add(uri)

        sub_type = _binding_val(row, "substation").lower()
        if sub_type in (
            "traction",
            "generation",
            "converter",
            "industrial",
            "transition",
            "minor_distribution",
        ):
            continue

        raw_name = _binding_val(row, "name").strip()
        if raw_name and PRIVATE_SUBSTATION_PATTERN.search(raw_name):
            continue

        raw_v = _binding_val(row, "voltage")
        voltages = [int(m) for m in re.findall(r"\d+", raw_v)]
        if not voltages:
            continue
        max_v = max(voltages)
        if max_v >= 250000 or max_v < 30000:
            continue

        if max_v >= 120000:
            tier, kv = "bsp", 132
        elif max_v >= 60000:
            tier, kv = "primary", 66
        else:
            tier, kv = "primary", 33

        geom_wkt = _binding_val(row, "geom")
        try:
            geom = shapely_wkt.loads(geom_wkt)
            pt = geom.centroid
            lon, lat = float(pt.x), float(pt.y)
        except Exception:
            continue

        if not GB_AC_CLIP_POLYGON.contains(Point(lon, lat)):
            continue

        # Skip if within ~350 m of an already-mapped Grid Supply Point diamond.
        near_gsp = False
        for g in gsps_list:
            if math.hypot((lon - g["lon"]) * 0.62, lat - g["lat"]) < 0.0035:
                near_gsp = True
                break
        if near_gsp:
            continue

        v_label = _format_voltage_label(voltages, kv)
        raw_op = _binding_val(row, "operator")

        candidates.append(
            {
                "name": raw_name,
                "tier": tier,
                "kv": kv,
                "v_label": v_label,
                "raw_op": raw_op,
                "lat": lat,
                "lon": lon,
            }
        )

    # Deduplicate overlapping node+way records within ~250 m, preferring higher kV then named.
    candidates.sort(key=lambda c: (-c["kv"], 0 if c["name"] else 1, -len(c["name"])))
    grid_buckets: dict[tuple[int, int], list[dict[str, Any]]] = {}
    deduped: list[dict[str, Any]] = []

    for c in candidates:
        bx = math.floor(c["lon"] / 0.003)
        by = math.floor(c["lat"] / 0.003)
        dup = False
        for nx in range(bx - 2, bx + 3):
            for ny in (by - 1, by, by + 1):
                for prev in grid_buckets.get((nx, ny), ()):
                    if math.hypot((c["lon"] - prev["lon"]) * 0.62, c["lat"] - prev["lat"]) < 0.0025:
                        dup = True
                        break
                if dup:
                    break
            if dup:
                break
        if not dup:
            deduped.append(c)
            grid_buckets.setdefault((bx, by), []).append(c)

    # Group GSPs by DSO region for fast parent-GSP snapping.
    gsps_by_dso: dict[int, list[dict[str, Any]]] = {}
    for g in gsps_list:
        gsps_by_dso.setdefault(int(g["dno_region_id"]), []).append(g)

    items: list[list[Any]] = []
    bsp_count = 0
    primary_count = 0

    for idx, c in enumerate(deduped, start=1):
        pt = Point(c["lon"], c["lat"])
        dno_id = 0
        fallback_op = "DSO"
        for rid, op_name, poly in dno_polys:
            if poly.contains(pt):
                dno_id = rid
                fallback_op = op_name
                break

        # Find nearest parent GSP (prefer same DSO region).
        pool = gsps_by_dso.get(dno_id) or gsps_list
        best_gsp = None
        best_d = 1e9
        for g in pool:
            d = math.hypot((c["lon"] - g["lon"]) * 0.62, c["lat"] - g["lat"])
            if d < best_d:
                best_d = d
                best_gsp = g
        if best_gsp is not None and dno_id == 0:
            dno_id = int(best_gsp["dno_region_id"])
            fallback_op = dno_op_by_id.get(dno_id, "DSO")

        op_name = _normalize_dso_operator(c["raw_op"], fallback_op)
        display_name = c["name"] or (
            f"{c['kv']} kV Bulk Supply Point" if c["tier"] == "bsp" else f"{c['kv']} kV Primary Substation"
        )
        # Clean redundant trailing "Substation" / "Electrical Substation" noise while keeping clarity.
        if c["tier"] == "bsp":
            bsp_count += 1
        else:
            primary_count += 1

        items.append(
            [
                idx,
                display_name,
                c["tier"],
                c["kv"],
                c["v_label"],
                op_name,
                best_gsp["id"] if best_gsp else "",
                dno_id,
                round(c["lat"], 4),
                round(c["lon"], 4),
            ]
        )

    print(
        f"  Built {len(items)} GB substations ({bsp_count} BSPs @ 132 kV, {primary_count} Primaries @ 66/33 kV)"
    )
    return {
        "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "OpenStreetMap (ODbL) via QLever",
        "counts": {"total": len(items), "bsp": bsp_count, "primary": primary_count},
        "fields": ["id", "name", "tier", "kv", "v_label", "op", "gsp_id", "dno_id", "lat", "lon"],
        "items": items,
    }


def _atomic_write_json(payload: dict[str, Any], path: Path, compact: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp_path = path.with_suffix(path.suffix + ".tmp")
    if compact:
        text = json.dumps(payload, separators=(",", ":"), ensure_ascii=False)
    else:
        text = json.dumps(payload, indent=2, ensure_ascii=False) + "\n"
    tmp_path.write_text(text, encoding="utf-8")
    tmp_path.replace(path)


OVERPASS_MIRRORS = (
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
)

ISLAND_OWF_EXCLUDE_PATTERN = re.compile(
    r"wind\s*farm|\bowf\b|inter.?array|array\s*cable|export\s*cable|offshore\s*wind|"
    r"walney|duddon|ormonde|barrow\s*offshore|burbo|gwynt|rhyl\s*flats|north\s*hoyle|"
    r"robin\s*rigg|hornsea|dogger|east\s*anglia|triton|race\s*bank|sheringham|dudgeon|"
    r"lincs|lynn|inner\s*dowsing|london\s*array|thanet|rampion|galloper|gabbard|"
    r"beatrice|moray|seagreen|neart|kincardine|hywind|sofia|norfolk|berwick|"
    r"western\s*link|moyle|east.?west|greenlink|ifa|eleclink|britned|nemo|viking|"
    r"north\s*sea|shetland\s*hvdc|caithness|kintyre.?hunterston",
    re.IGNORECASE,
)


def _query_overpass_osm(query: str, label: str) -> list[dict[str, Any]]:
    """Run an Overpass API query across public mirrors with retry."""
    last_err: Exception | None = None
    for endpoint in OVERPASS_MIRRORS:
        for attempt in (1, 2):
            try:
                print(f"  Querying Overpass ({label}) via {endpoint} [attempt {attempt}]...")
                resp = requests.post(
                    endpoint,
                    data={"data": query},
                    headers=REQUEST_HEADERS,
                    timeout=110,
                )
                resp.raise_for_status()
                els = resp.json().get("elements", [])
                print(f"    Received {len(els)} OSM elements")
                return els
            except Exception as exc:
                last_err = exc
                print(f"    Overpass attempt failed ({exc})", file=sys.stderr)
                time.sleep(2 * attempt)
    raise RuntimeError(f"Overpass OSM query failed for {label}: {last_err}")


def _classify_island_group(lat: float, lon: float) -> tuple[str, str]:
    """Return (island_group, default_operator) for a British Isles coordinate."""
    if lat >= 59.45:
        return "Shetland", "SSEN Distribution"
    if 58.55 <= lat < 59.45 and -3.70 <= lon <= -2.20:
        return "Orkney", "SSEN Distribution"
    if 56.90 <= lat <= 58.60 and lon <= -6.12:
        return "Outer Hebrides", "SSEN Distribution"
    if 57.00 <= lat <= 57.75 and -6.65 <= lon <= -5.55:
        return "Skye & Inner Sound", "SSEN Distribution"
    if 56.25 <= lat <= 57.10 and -7.10 <= lon <= -5.10:
        return "Mull, Coll & Tiree", "SSEN Distribution"
    if 55.60 <= lat < 56.25 and -6.60 <= lon <= -5.60:
        return "Islay, Jura & Colonsay", "SSEN Distribution"
    if 55.40 <= lat < 56.20 and -5.60 <= lon <= -4.85:
        return "Arran, Bute & Cumbrae", "SSEN / SP Energy Networks"
    if 55.60 <= lat <= 55.74 and -1.90 <= lon <= -1.70:
        return "Holy Island (Lindisfarne)", "Northern Powergrid"
    if 53.85 <= lat <= 54.45 and -4.90 <= lon <= -3.00:
        return "Isle of Man", "Manx Utilities"
    if 50.65 <= lat <= 50.88 and -1.70 <= lon <= -1.00:
        return "Isle of Wight", "SSEN Distribution"
    if 49.80 <= lat <= 50.20 and -6.55 <= lon <= -5.50:
        return "Isles of Scilly", "National Grid Electricity Distribution"
    if 49.65 <= lat <= 49.76 and -2.30 <= lon <= -2.10:
        return "Alderney", "Alderney Electricity"
    if 49.40 <= lat <= 49.46 and -2.40 <= lon <= -2.32:
        return "Sark", "Sark Electricity"
    if 49.38 <= lat <= 49.55 and -2.72 <= lon <= -2.42:
        return "Guernsey", "Guernsey Electricity"
    if 49.10 <= lat <= 49.38 and -2.45 <= lon <= -1.40:
        return "Jersey", "Jersey Electricity"
    return "British Isles Islands", "Distribution Network Operator"


def _is_on_island_33kv(lat: float, lon: float) -> bool:
    """Keep 33 kV overhead backbones on inhabited islands while excluding mainland GB."""
    # Isle of Man
    if 54.03 <= lat <= 54.43 and -4.83 <= lon <= -4.29:
        return True
    # Shetland & Orkney
    if lat >= 58.74 and -3.48 <= lon <= -0.70:
        return True
    # Outer Hebrides (Lewis, Harris, North/South Uist, Benbecula, Barra)
    if 56.92 <= lat <= 58.55 and -7.65 <= lon <= -6.12:
        return True
    # Mull, Coll, Tiree, Iona (west of Sound of Mull / Firth of Lorn mainland)
    if 56.28 <= lat <= 56.72 and -7.05 <= lon <= -5.65:
        return True
    # Islay, Jura, Colonsay, Gigha (west of Kintyre mainland ~ -5.66)
    if 55.60 <= lat <= 56.15 and -6.55 <= lon <= -5.68:
        return True
    # Isle of Arran
    if 55.43 <= lat <= 55.73 and -5.42 <= lon <= -5.06:
        return True
    # Isle of Bute & Great Cumbrae
    if 55.72 <= lat <= 55.92 and -5.18 <= lon <= -4.90:
        return True
    return False


def _normalize_fuel_tag(raw: str) -> str:
    val = (raw or "").strip().lower()
    if "gas" in val:
        return "CCGT"
    if "hydro" in val:
        return "NPSHYD"
    if "wind" in val:
        return "WIND"
    if "solar" in val:
        return "SOLAR"
    if "battery" in val:
        return "BATTERY"
    if "waste" in val or "bio" in val:
        return "BIOMASS"
    if "oil" in val or "diesel" in val:
        return "OIL"
    return "OTHER"


def _parse_mw_tag(raw: str) -> float | None:
    if not raw:
        return None
    m = re.search(r"([0-9]+(?:\.[0-9]+)?)\s*(gw|mw|kw)?", raw.strip(), re.IGNORECASE)
    if not m:
        return None
    val = float(m.group(1))
    unit = (m.group(2) or "mw").lower()
    if unit == "gw":
        return round(val * 1000.0, 2)
    if unit == "kw":
        return round(val / 1000.0, 3)
    return round(val, 2)


def build_island_grids(cache_dir: Path | None = None) -> dict[str, Any]:
    """Pre-bake British Isles island subsea cables, Crown Dependency grids & off-grid microgrids."""
    print("Building site/static/island_grids.geojson from OpenStreetMap (ODbL)...")

    raw_sub_path = (cache_dir / "osm_islands_raw.json") if cache_dir else None
    raw_33kv_path = (cache_dir / "osm_island_33kv_lines.json") if cache_dir else None

    if raw_sub_path and raw_sub_path.exists():
        print(f"  Loading cached Overpass island cables & Crown Dependencies from {raw_sub_path}")
        sub_els = json.loads(raw_sub_path.read_text(encoding="utf-8"))
    else:
        q_sub = """
        [out:json][timeout:90];
        (
          way["power"="cable"]["location"="underwater"](55.2,-8.2,61.1,-0.5);
          way["power"="cable"]["submarine"="yes"](55.2,-8.2,61.1,-0.5);
          way["power"="cable"]["location"="underwater"](49.8,-6.5,50.2,-5.5);
          way["power"="cable"]["location"="underwater"](50.68,-1.65,50.86,-1.05);
          way["power"="cable"]["location"="underwater"](49.0,-2.8,49.8,-1.4);
          nwr["power"~"^(substation|plant|line|cable)$"](54.03,-4.83,54.43,-4.29);
          nwr["power"~"^(substation|plant|line|cable)$"](49.15,-2.28,49.28,-2.00);
          nwr["power"~"^(substation|plant|line|cable)$"](49.40,-2.70,49.75,-2.12);
          nwr["power"~"^(substation|plant|cable)$"](49.86,-6.44,50.00,-6.22);
        );
        out tags geom;
        """
        sub_els = _query_overpass_osm(q_sub, "British Isles island subsea & Crown Dependencies")

    if raw_33kv_path and raw_33kv_path.exists():
        print(f"  Loading cached Overpass 33 kV island lines from {raw_33kv_path}")
        oh_els = json.loads(raw_33kv_path.read_text(encoding="utf-8"))
    else:
        q_33 = """
        [out:json][timeout:60];
        (
          way["power"="minor_line"]["voltage"="33000"](54.03,-4.83,54.43,-4.29);
          way["power"="line"]["voltage"="33000"](54.03,-4.83,54.43,-4.29);
          way["power"="minor_line"]["voltage"="33000"](59.84,-1.85,60.86,-0.70);
          way["power"="line"]["voltage"="33000"](59.84,-1.85,60.86,-0.70);
          way["power"="minor_line"]["voltage"="33000"](58.72,-3.48,59.40,-2.35);
          way["power"="line"]["voltage"="33000"](58.72,-3.48,59.40,-2.35);
          way["power"="minor_line"]["voltage"="33000"](56.92,-7.65,58.55,-6.10);
          way["power"="line"]["voltage"="33000"](56.92,-7.65,58.55,-6.10);
          way["power"="minor_line"]["voltage"="33000"](56.28,-7.05,56.72,-5.63);
          way["power"="line"]["voltage"="33000"](56.28,-7.05,56.72,-5.63);
          way["power"="minor_line"]["voltage"="33000"](55.43,-6.55,56.18,-4.92);
          way["power"="line"]["voltage"="33000"](55.43,-6.55,56.18,-4.92);
        );
        out tags geom;
        """
        oh_els = _query_overpass_osm(q_33, "British Isles 33 kV island overhead backbones")

    features: list[dict[str, Any]] = []
    seen_way_ids: set[int] = set()
    counts = {"subsea_cables": 0, "island_lines": 0, "island_stations": 0, "island_substations": 0, "microgrids": 0}

    def _simplify_coords(geom_pts: list[dict[str, float]], tol: float = 0.00045) -> list[list[float]]:
        coords = [(float(p["lon"]), float(p["lat"])) for p in geom_pts]
        if len(coords) < 2:
            return []
        ls = LineString(coords)
        if len(coords) > 6:
            ls = ls.simplify(tol, preserve_topology=False)
        return [[round(x, 5), round(y, 5)] for x, y in ls.coords]

    # 1. Subsea island cables + Crown Dependency internal 33/90 kV cables
    for e in sub_els:
        if e.get("type") != "way":
            continue
        wid = int(e.get("id", 0))
        if wid in seen_way_ids:
            continue
        tags = e.get("tags", {})
        if tags.get("power") != "cable":
            continue
        geom = e.get("geometry") or []
        if len(geom) < 2:
            continue

        loc = tags.get("location", "").lower()
        is_subsea = loc == "underwater" or tags.get("submarine") == "yes" or tags.get("cable:type") == "submarine"
        name = tags.get("name", "").strip()
        op = tags.get("operator", "").strip()
        if ISLAND_OWF_EXCLUDE_PATTERN.search(name) or ISLAND_OWF_EXCLUDE_PATTERN.search(op):
            continue

        vs = [int(m) for m in re.findall(r"\d+", tags.get("voltage", ""))]
        max_v = max(vs) if vs else 0
        kv = max_v // 1000 if max_v >= 1000 else 0

        mid = geom[len(geom) // 2]
        mlat, mlon = float(mid["lat"]), float(mid["lon"])

        if is_subsea:
            if max_v > 140000:
                continue
            # Skip already-represented 90 kV subsea interconnectors (Isle of Man, Normandie, GJ1 are in grid_lines.geojson)
            if kv == 90 and any(k in name.lower() for k in ("iom/uk", "normandie", "guernsey-jersey")):
                continue
            # Exclude North Sea OWF zones east of Orkney/Caithness
            if 56.2 <= mlat <= 58.6 and mlon > -3.3:
                continue
            # Skip short mainland river crossings away from islands (e.g. Beauly Firth)
            if 57.4 <= mlat <= 57.8 and -4.5 <= mlon <= -3.8:
                continue
            coords = _simplify_coords(geom, tol=0.0005)
            if len(coords) < 2:
                continue
            group, default_op = _classify_island_group(mlat, mlon)
            # Infer default voltage for untagged Scottish inter-island subsea links
            if kv == 0:
                kv = 33 if mlat >= 60.3 else 11
            seen_way_ids.add(wid)
            features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "LineString", "coordinates": coords},
                    "properties": {
                        "id": f"isl-cable-{wid}",
                        "kind": "island_cable",
                        "subsea": True,
                        "line_type": "subsea",
                        "voltage_kv": kv,
                        "island_group": group,
                        "name": name or f"{group} {kv} kV Subsea Cable",
                        "operator": op or default_op,
                        "note": (
                            f"{kv} kV AC submarine power cable serving {group} "
                            f"(OpenStreetMap ODbL)."
                        ),
                    },
                }
            )
            counts["subsea_cables"] += 1
        else:
            # Internal Crown Dependency underground 33 kV / 90 kV cables (IoM & Jersey/Guernsey)
            if kv not in (33, 66, 90):
                continue
            if any(k in name.lower() for k in ("normandie", "guernsey-jersey", "iom/uk")):
                continue
            coords = _simplify_coords(geom, tol=0.0003)
            if len(coords) < 2:
                continue
            group, default_op = _classify_island_group(mlat, mlon)
            seen_way_ids.add(wid)
            features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "LineString", "coordinates": coords},
                    "properties": {
                        "id": f"isl-ug-{wid}",
                        "kind": "island_cable",
                        "subsea": False,
                        "line_type": "underground",
                        "voltage_kv": kv,
                        "island_group": group,
                        "name": name or f"{group} {kv} kV Cable",
                        "operator": op or default_op,
                        "note": f"{kv} kV AC underground distribution circuit on {group} (OpenStreetMap ODbL).",
                    },
                }
            )
            counts["island_lines"] += 1

    # 2. 33 kV island overhead backbones (Shetland, Orkney, Outer Hebrides, Mull, Islay, Jura, Arran, Bute, IoM)
    for e in oh_els:
        if e.get("type") != "way":
            continue
        wid = int(e.get("id", 0))
        if wid in seen_way_ids:
            continue
        geom = e.get("geometry") or []
        if len(geom) < 2:
            continue
        mid = geom[len(geom) // 2]
        mlat, mlon = float(mid["lat"]), float(mid["lon"])
        if not _is_on_island_33kv(mlat, mlon):
            continue
        tags = e.get("tags", {})
        name = tags.get("name", "").strip()
        op = tags.get("operator", "").strip()
        if ISLAND_OWF_EXCLUDE_PATTERN.search(name):
            continue
        coords = _simplify_coords(geom, tol=0.0005)
        if len(coords) < 2:
            continue
        group, default_op = _classify_island_group(mlat, mlon)
        seen_way_ids.add(wid)
        features.append(
            {
                "type": "Feature",
                "geometry": {"type": "LineString", "coordinates": coords},
                "properties": {
                    "id": f"isl-oh-{wid}",
                    "kind": "island_cable",
                    "subsea": False,
                    "line_type": "overhead",
                    "voltage_kv": 33,
                    "island_group": group,
                    "name": name or f"{group} 33 kV Island Backbone",
                    "operator": op or default_op,
                    "note": f"33 kV overhead distribution backbone on {group} (OpenStreetMap ODbL).",
                },
            }
        )
        counts["island_lines"] += 1

    # 3. Curated supplemental island links absent from Overpass voltage tags (Holy Island causeway 20 kV, Guernsey 90 kV Vale-Barker's Quarry)
    supplemental_links = [
        {
            "id": "isl-lindisfarne-20kv",
            "name": "Holy Island (Lindisfarne) 20 kV Causeway Feeder",
            "island_group": "Holy Island (Lindisfarne)",
            "operator": "Northern Powergrid",
            "voltage_kv": 20,
            "subsea": True,
            "line_type": "subsea",
            "coords": [[-1.8550, 55.6635], [-1.8330, 55.6765], [-1.8165, 55.6808], [-1.7975, 55.6710]],
            "note": "20 kV buried/tidal causeway feeder supplying Holy Island (Lindisfarne) from Northumberland.",
        },
        {
            "id": "isl-guernsey-vale-barkers",
            "name": "Guernsey 90 kV Link (Vale – Barker's Quarry)",
            "island_group": "Guernsey",
            "operator": "Guernsey Electricity",
            "voltage_kv": 90,
            "subsea": False,
            "line_type": "underground",
            "coords": [[-2.5172, 49.4846], [-2.5260, 49.4795], [-2.5329, 49.4732]],
            "note": "90 kV underground link connecting GJ1 landing / Vale Power Station to Barker's Quarry substation.",
        },
    ]
    for sl in supplemental_links:
        features.append(
            {
                "type": "Feature",
                "geometry": {"type": "LineString", "coordinates": sl["coords"]},
                "properties": {
                    "id": sl["id"],
                    "kind": "island_cable",
                    "subsea": sl["subsea"],
                    "line_type": sl["line_type"],
                    "voltage_kv": sl["voltage_kv"],
                    "island_group": sl["island_group"],
                    "name": sl["name"],
                    "operator": sl["operator"],
                    "note": sl["note"],
                },
            }
        )
        counts["subsea_cables" if sl["subsea"] else "island_lines"] += 1

    # 4. Crown Dependency & Isles of Scilly Power Stations & Substations from OSM
    for e in sub_els:
        tags = e.get("tags", {})
        ptype = tags.get("power")
        if ptype not in ("plant", "substation"):
            continue
        geom = e.get("geometry")
        if geom:
            lat = sum(float(p["lat"]) for p in geom) / len(geom)
            lon = sum(float(p["lon"]) for p in geom) / len(geom)
        elif "lat" in e and "lon" in e:
            lat, lon = float(e["lat"]), float(e["lon"])
        elif "bounds" in e:
            b = e["bounds"]
            lat = (float(b["minlat"]) + float(b["maxlat"])) / 2.0
            lon = (float(b["minlon"]) + float(b["maxlon"])) / 2.0
        else:
            continue

        name = tags.get("name", "").strip()
        op = tags.get("operator", "").strip()
        group, default_op = _classify_island_group(lat, lon)

        if ptype == "plant":
            if not name:
                continue
            # Pulrose, La Collette, and Vale already have dedicated dynamic Crown Dependency station markers in main.js
            if name.lower() in (
                "pulrose power station",
                "la collette power station",
                "vale power station",
            ):
                continue
            src = tags.get("plant:source") or tags.get("generator:source") or ""
            fuel = _normalize_fuel_tag(src)
            cap_mw = _parse_mw_tag(tags.get("plant:output:electricity") or "")
            is_offgrid = group in ("Alderney", "Sark")
            status = "Off-grid island generation" if is_offgrid else "Island generation (outside Elexon BM)"
            features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [round(lon, 5), round(lat, 5)]},
                    "properties": {
                        "id": f"isl-plant-{e.get('id')}",
                        "kind": "island_node",
                        "node_role": "microgrid" if is_offgrid else "island_station",
                        "name": name,
                        "island_group": group,
                        "fuel": fuel,
                        "capacity_mw": cap_mw,
                        "voltage_kv": 90 if group in ("Jersey", "Guernsey", "Isle of Man") else 33 if group == "Isles of Scilly" else 11,
                        "operator": op or default_op,
                        "connection_type": "Off-Grid Island Grid" if is_offgrid else "Subsea Interconnected Island",
                        "note": (
                            f"{name} ({cap_mw:g} MW {src or fuel.lower()}) on {group}. {status}."
                            if cap_mw is not None
                            else f"{name} on {group}. {status}."
                        ),
                    },
                }
            )
            counts["microgrids" if is_offgrid else "island_stations"] += 1
        elif ptype == "substation":
            vraw = tags.get("voltage", "")
            vs = [int(m) for m in re.findall(r"\d+", vraw)]
            max_v = max(vs) if vs else 0
            kv = max_v // 1000 if max_v >= 1000 else 0
            keep_sub = kv >= 33 or any(
                k in name.lower()
                for k in ("primary", "bar point", "pentle bay", "archirondel", "rue des pres", "barker")
            )
            if not keep_sub:
                continue
            sub_label = name
            if not sub_label:
                if group == "Isle of Man" and kv == 90:
                    sub_label = "Pulrose 90/33 kV Substation"
                elif group == "Isle of Man" and abs(lat - 54.228) < 0.02:
                    sub_label = "Laxey 33 kV Substation"
                elif group == "Isle of Man" and abs(lat - 54.200) < 0.02:
                    sub_label = "Peel 33 kV Substation"
                elif group == "Isle of Man" and abs(lat - 54.081) < 0.02:
                    sub_label = "Castletown 33 kV Substation"
                else:
                    sub_label = f"{group} {kv or 33} kV Substation"
            features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [round(lon, 5), round(lat, 5)]},
                    "properties": {
                        "id": f"isl-sub-{e.get('id')}",
                        "kind": "island_node",
                        "node_role": "island_substation",
                        "name": sub_label,
                        "island_group": group,
                        "voltage_kv": kv or 11,
                        "operator": op or default_op,
                        "connection_type": "Subsea Interconnected Island",
                        "note": f"{kv or 11} kV island substation on {group} (OpenStreetMap ODbL).",
                    },
                }
            )
            counts["island_substations"] += 1

    # 5. Iconic British Isles Off-Grid Renewable Microgrids & Key Scottish Island Standby Hubs
    curated_nodes = [
        {
            "id": "isl-microgrid-eigg",
            "node_role": "microgrid",
            "name": "Isle of Eigg Community Microgrid",
            "island_group": "Small Isles (Eigg)",
            "fuel": "WIND",
            "capacity_mw": 0.274,
            "voltage_kv": 11,
            "operator": "Eigg Electric",
            "connection_type": "Off-Grid 100% Renewable Microgrid",
            "lat": 56.9005,
            "lon": -6.1475,
            "note": "World-famous community-owned off-grid microgrid: 100 kW Laig Hydro + 150 kW solar + 24 kW wind + battery bank, supplying ~95% renewable power year-round.",
        },
        {
            "id": "isl-microgrid-fair-isle",
            "node_role": "microgrid",
            "name": "Fair Isle Wind & Battery Microgrid",
            "island_group": "Fair Isle",
            "fuel": "WIND",
            "capacity_mw": 0.34,
            "voltage_kv": 3.3,
            "operator": "Fair Isle Electricity Company",
            "connection_type": "Off-Grid Community Microgrid",
            "lat": 59.5326,
            "lon": -1.6290,
            "note": "Europe's pioneering commercial wind microgrid (est. 1982, upgraded 2018): 3×60 kW wind turbines, 126 kW battery storage, district heating dump-load, and 160 kW backup diesel.",
        },
        {
            "id": "isl-microgrid-foula",
            "node_role": "microgrid",
            "name": "Foula Island Microgrid",
            "island_group": "Foula",
            "fuel": "NPSHYD",
            "capacity_mw": 0.08,
            "voltage_kv": 0.4,
            "operator": "Foula Electricity Trust",
            "connection_type": "Off-Grid Community Microgrid",
            "lat": 60.1325,
            "lon": -2.0635,
            "note": "Britain's most remote permanently inhabited island microgrid: micro-hydro, wind, solar PV, battery storage, and backup diesel.",
        },
        {
            "id": "isl-microgrid-rum",
            "node_role": "microgrid",
            "name": "Isle of Rùm Hydro Microgrid",
            "island_group": "Small Isles (Rùm)",
            "fuel": "NPSHYD",
            "capacity_mw": 0.10,
            "voltage_kv": 11,
            "operator": "NatureScot / Isle of Rùm Community Trust",
            "connection_type": "Off-Grid Microgrid",
            "lat": 57.0110,
            "lon": -6.2755,
            "note": "Isolated community microgrid at Kinloch powered primarily by micro-hydro with backup diesel generation.",
        },
        {
            "id": "isl-microgrid-canna",
            "node_role": "microgrid",
            "name": "Isle of Canna Renewable Microgrid",
            "island_group": "Small Isles (Canna)",
            "fuel": "WIND",
            "capacity_mw": 0.06,
            "voltage_kv": 0.4,
            "operator": "National Trust for Scotland",
            "connection_type": "Off-Grid Renewable Microgrid",
            "lat": 57.0575,
            "lon": -6.5060,
            "note": "Off-grid island microgrid powered by wind turbines, solar PV, and battery storage.",
        },
        {
            "id": "isl-microgrid-muck",
            "node_role": "microgrid",
            "name": "Isle of Muck Community Microgrid",
            "island_group": "Small Isles (Muck)",
            "fuel": "WIND",
            "capacity_mw": 0.06,
            "voltage_kv": 0.4,
            "operator": "Isle of Muck Community",
            "connection_type": "Off-Grid Renewable Microgrid",
            "lat": 56.8350,
            "lon": -6.2400,
            "note": "Off-grid island microgrid combining wind, solar PV, battery bank, and backup diesel.",
        },
        {
            "id": "isl-microgrid-lundy",
            "node_role": "microgrid",
            "name": "Lundy Island Microgrid",
            "island_group": "Lundy",
            "fuel": "OIL",
            "capacity_mw": 0.15,
            "voltage_kv": 0.4,
            "operator": "Landmark Trust",
            "connection_type": "Off-Grid Island Microgrid",
            "lat": 51.1688,
            "lon": -4.6635,
            "note": "Isolated Bristol Channel island microgrid supplying Lundy village and lighthouse via diesel generators and solar/battery storage.",
        },
        {
            "id": "isl-node-lindisfarne",
            "node_role": "island_substation",
            "name": "Holy Island (Lindisfarne) 20 kV Terminal",
            "island_group": "Holy Island (Lindisfarne)",
            "fuel": "OTHER",
            "capacity_mw": None,
            "voltage_kv": 20,
            "operator": "Northern Powergrid",
            "connection_type": "Mainland-Linked Island (20 kV Causeway)",
            "lat": 55.6710,
            "lon": -1.7975,
            "note": "Tidal island supplied from Northumberland mainland via a 20 kV feeder running along the Lindisfarne causeway.",
        },
        {
            "id": "isl-station-kirkwall",
            "node_role": "island_station",
            "name": "Kirkwall Power Station & Orkney ANM Hub",
            "island_group": "Orkney",
            "fuel": "OIL",
            "capacity_mw": 16.0,
            "voltage_kv": 33,
            "operator": "SSEN Distribution",
            "connection_type": "Mainland-Linked Island (2×33 kV Subsea)",
            "lat": 58.9852,
            "lon": -2.9612,
            "note": "Orkney's 16 MW standby generation & Active Network Management hub balancing >50 MW of island wind/marine generation across two 33 kV Pentland Firth subsea cables (220 kV link under construction).",
        },
        {
            "id": "isl-station-battery-point",
            "node_role": "island_station",
            "name": "Battery Point Power Station (Stornoway)",
            "island_group": "Outer Hebrides",
            "fuel": "OIL",
            "capacity_mw": 24.0,
            "voltage_kv": 33,
            "operator": "SSEN Distribution",
            "connection_type": "Mainland-Linked Island (33 kV Subsea)",
            "lat": 58.2036,
            "lon": -6.3748,
            "note": "24 MW standby diesel station supporting Lewis, Harris, and the Outer Hebrides 33 kV network alongside the Skye–Harris subsea cable (Western Isles HVDC link planned).",
        },
    ]

    for cn in curated_nodes:
        features.append(
            {
                "type": "Feature",
                "geometry": {"type": "Point", "coordinates": [cn["lon"], cn["lat"]]},
                "properties": {
                    "id": cn["id"],
                    "kind": "island_node",
                    "node_role": cn["node_role"],
                    "name": cn["name"],
                    "island_group": cn["island_group"],
                    "fuel": cn["fuel"],
                    "capacity_mw": cn["capacity_mw"],
                    "voltage_kv": cn["voltage_kv"],
                    "operator": cn["operator"],
                    "connection_type": cn["connection_type"],
                    "note": cn["note"],
                },
            }
        )
        if cn["node_role"] == "microgrid":
            counts["microgrids"] += 1
        elif cn["node_role"] == "island_station":
            counts["island_stations"] += 1
        else:
            counts["island_substations"] += 1

    print(
        f"  Built island grids: {counts['subsea_cables']} subsea cables, "
        f"{counts['island_lines']} island backbone circuits, "
        f"{counts['island_stations']} island stations, "
        f"{counts['island_substations']} island substations, "
        f"{counts['microgrids']} off-grid microgrids"
    )
    return {
        "type": "FeatureCollection",
        "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "OpenStreetMap (ODbL) via Overpass API + curated off-grid British Isles microgrids",
        "counts": counts,
        "features": features,
    }


def build_gsp_regions(zip_path: Path | None = None) -> dict[str, Any]:
    """Pre-bake ~357 official NESO GB Grid Supply Point catchment polygons with exact km² area."""
    import io
    import zipfile

    print("Building site/static/gsp_regions.geojson from NESO Open Data (GSP Regions 2026)...")
    if zip_path and zip_path.exists():
        print(f"  Reading local NESO GSP Regions ZIP: {zip_path}")
        raw_zip = zip_path.read_bytes()
    else:
        print(f"  Downloading {NESO_GSP_REGIONS_ZIP_URL} ...")
        resp = requests.get(NESO_GSP_REGIONS_ZIP_URL, headers=REQUEST_HEADERS, timeout=90)
        resp.raise_for_status()
        raw_zip = resp.content

    with zipfile.ZipFile(io.BytesIO(raw_zip)) as zf:
        geo4326 = json.loads(zf.read("Proj_4326/GSP_regions_4326_20260209.geojson").decode("utf-8"))
        geo27700 = json.loads(zf.read("Proj_27700/GSP_regions_27700_20260209.geojson").decode("utf-8"))

    # Exact polygon area in km² from OSGB36 (EPSG:27700)
    area_by_fid: dict[Any, float] = {}
    for f27 in geo27700.get("features", []):
        fid = f27.get("properties", {}).get("fid")
        try:
            area_by_fid[fid] = round(shape(f27["geometry"]).area / 1_000_000.0, 2)
        except Exception:
            continue

    # Load pre-baked gsps.json for human names, DNO mapping & ID linkage
    gsp_by_id: dict[str, dict[str, Any]] = {}
    gsp_by_base: dict[str, list[dict[str, Any]]] = {}
    gsp_by_stem4: dict[str, list[dict[str, Any]]] = {}
    if OUTPUT_GSPS_PATH.exists():
        gsps_payload = json.loads(OUTPUT_GSPS_PATH.read_text(encoding="utf-8"))
        for g in gsps_payload.get("gsps", []):
            gid = str(g.get("id") or "").strip()
            if not gid:
                continue
            gsp_by_id[gid] = g
            base = gid.split("_")[0]
            gsp_by_base.setdefault(base, []).append(g)
            if len(base) >= 4:
                gsp_by_stem4.setdefault(base[:4], []).append(g)

    def _round_coords(obj: Any) -> Any:
        if isinstance(obj, list):
            if obj and isinstance(obj[0], (int, float)):
                return [round(float(obj[0]), 4), round(float(obj[1]), 4)]
            return [_round_coords(x) for x in obj]
        return obj

    EXTRA_GSP_NAMES = {
        "GREM_P": "Gremista (Shetland)",
        "STOR_P": "Stornoway (Outer Hebrides)",
        "QUOI_P": "Quoich",
        "FERRB_M": "Ferrybridge",
        "ISLI_1": "Islington",
        "BARKR_C": "Barking",
        "BARKR_A": "Barking",
        "SAFO_1": "Saffron Walden",
        "AXMI_H": "Axminster",
        "AXMI_L": "Axminster",
    }

    features: list[dict[str, Any]] = []
    matched_count = 0
    for f in geo4326.get("features", []):
        props = f.get("properties") or {}
        raw_gsp_str = str(props.get("GSPs") or "").strip()
        if not raw_gsp_str or raw_gsp_str.startswith("Off_NETS"):
            continue
        fid = props.get("fid")
        gsp_group = str(props.get("GSPGroup") or "").strip()
        dno_info = GSP_GROUP_TO_DNO.get(gsp_group, {})
        dno_rid = dno_info.get("region_id")
        dno_name = dno_info.get("dnoregion") or dno_info.get("shortname") or ""

        # Resolve single or pipe-separated GSP codes to gsps.json IDs
        tokens = [t.strip() for t in raw_gsp_str.replace("|", ",").split(",") if t.strip()]
        linked_ids: list[str] = []
        primary_gsp: dict[str, Any] | None = None
        for tok in tokens:
            if tok in gsp_by_id:
                linked_ids.append(tok)
                if primary_gsp is None:
                    primary_gsp = gsp_by_id[tok]
                continue
            base = tok.split("_")[0]
            cands = gsp_by_base.get(base) or (gsp_by_stem4.get(base[:4]) if len(base) >= 4 else None) or []
            if dno_rid is not None:
                same_dno = [c for c in cands if c.get("dno_region_id") == dno_rid]
                if same_dno:
                    cands = same_dno
            if cands:
                linked_ids.append(cands[0]["id"])
                if primary_gsp is None:
                    primary_gsp = cands[0]

        linked_ids = list(dict.fromkeys(linked_ids))
        if linked_ids:
            matched_count += 1

        # Clean geometry (prune tiny coastal rock slivers < 0.00015 deg² while keeping main island(s))
        geom = shape(f["geometry"])
        if geom.is_empty:
            continue
        if isinstance(geom, MultiPolygon):
            parts = sorted(geom.geoms, key=lambda p: p.area, reverse=True)
            kept = [parts[0]] + [p for p in parts[1:] if p.area >= 0.00015]
            geom = kept[0] if len(kept) == 1 else MultiPolygon(kept)
        simp = geom.simplify(0.0035, preserve_topology=True)
        if simp.is_empty:
            simp = geom
        centroid = simp.representative_point()
        m = mapping(simp)
        m["coordinates"] = _round_coords(m["coordinates"])

        primary_id = linked_ids[0] if linked_ids else raw_gsp_str
        human_name = (
            primary_gsp.get("name")
            if primary_gsp and primary_gsp.get("name")
            else EXTRA_GSP_NAMES.get(raw_gsp_str, raw_gsp_str)
        )
        if len(linked_ids) > 1:
            names = [gsp_by_id[i]["name"] for i in linked_ids if i in gsp_by_id and gsp_by_id[i].get("name")]
            if names:
                human_name = " / ".join(dict.fromkeys(names))

        area_km2 = area_by_fid.get(fid)
        if area_km2 is None or area_km2 <= 0:
            # Rough WGS84 fallback
            area_km2 = round(max(0.5, geom.area * 7200.0), 2)

        features.append(
            {
                "type": "Feature",
                "geometry": m,
                "properties": {
                    "id": primary_id,
                    "neso_code": raw_gsp_str,
                    "gsp_ids": linked_ids if linked_ids else [primary_id],
                    "name": human_name,
                    "gsp_group": gsp_group,
                    "dno_region_id": dno_rid if dno_rid is not None else (primary_gsp.get("dno_region_id") if primary_gsp else None),
                    "dno_name": dno_name or (primary_gsp.get("dno_name") if primary_gsp else ""),
                    "area_km2": area_km2,
                    "centroid": [round(float(centroid.x), 4), round(float(centroid.y), 4)],
                },
            }
        )

    print(f"  Built {len(features)} NESO GSP catchment polygons ({matched_count} linked directly to gsps.json)")
    return {
        "type": "FeatureCollection",
        "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "NESO Open Data — GIS Boundaries for GB Grid Supply Points (2026-02-09)",
        "count": len(features),
        "features": features,
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Pre-bake static GB power station registry, OSM grid lines, and NESO boundaries"
    )
    parser.add_argument(
        "--only-stations",
        action="store_true",
        help="Build only site/static/stations.json",
    )
    parser.add_argument(
        "--only-grid",
        action="store_true",
        help="Build only site/static/grid_lines.geojson",
    )
    parser.add_argument(
        "--only-boundaries",
        action="store_true",
        help="Build only site/static/boundaries.geojson",
    )
    parser.add_argument(
        "--only-gsps",
        action="store_true",
        help="Build only site/static/gsps.json",
    )
    parser.add_argument(
        "--only-132kv",
        action="store_true",
        help="Build only site/static/subtransmission_132kv.geojson",
    )
    parser.add_argument(
        "--only-primary",
        action="store_true",
        help="Build only site/static/primary_substations.json",
    )
    parser.add_argument(
        "--only-flow-model",
        action="store_true",
        help="Build only site/static/flow_model.json",
    )
    parser.add_argument(
        "--only-islands",
        action="store_true",
        help="Build only site/static/island_grids.geojson",
    )
    parser.add_argument(
        "--only-gsp-regions",
        action="store_true",
        help="Build only site/static/gsp_regions.geojson",
    )
    parser.add_argument(
        "--gsp-regions-zip",
        help="Optional local path to NESO gsp_regions_20260209.zip",
    )
    parser.add_argument(
        "--island-cache-dir",
        help="Optional directory with cached Overpass JSON dumps (osm_islands_raw.json, osm_island_33kv_lines.json)",
    )
    parser.add_argument(
        "--repd-csv",
        help="Optional local path to DESNZ REPD CSV instead of downloading from GOV.UK",
    )
    parser.add_argument(
        "--skip-repd",
        action="store_true",
        help="Skip REPD enrichment when building stations.json",
    )
    parser.add_argument(
        "--tolerance",
        type=float,
        default=0.0015,
        help="Douglas-Peucker simplification tolerance in degrees for grid_lines.geojson (default: 0.0015)",
    )
    args = parser.parse_args()

    any_only = (
        args.only_stations
        or args.only_grid
        or args.only_boundaries
        or args.only_gsps
        or args.only_132kv
        or args.only_primary
        or args.only_flow_model
        or args.only_islands
        or args.only_gsp_regions
    )
    do_boundaries = args.only_boundaries or not any_only
    do_stations = args.only_stations or not any_only
    do_grid = args.only_grid or not any_only
    do_gsps = args.only_gsps or not any_only
    do_132kv = args.only_132kv or not any_only
    do_primary = args.only_primary or not any_only
    do_flow_model = args.only_flow_model or not any_only
    do_islands = args.only_islands or not any_only
    do_gsp_regions = args.only_gsp_regions or not any_only

    if do_boundaries:
        boundaries_payload = build_boundaries()
        _atomic_write_json(boundaries_payload, OUTPUT_BOUNDARIES_PATH, compact=True)
        size_kb = OUTPUT_BOUNDARIES_PATH.stat().st_size / 1024
        print(
            f"Wrote {OUTPUT_BOUNDARIES_PATH.relative_to(REPO_ROOT)} "
            f"({len(boundaries_payload['features'])} features, {size_kb:.1f} KB)"
        )

    if do_stations:
        stations_payload = build_stations(skip_repd=args.skip_repd, repd_csv=args.repd_csv)
        _atomic_write_json(stations_payload, OUTPUT_STATIONS_PATH, compact=False)
        size_kb = OUTPUT_STATIONS_PATH.stat().st_size / 1024
        print(
            f"Wrote {OUTPUT_STATIONS_PATH.relative_to(REPO_ROOT)} "
            f"({stations_payload['stats']['station_count']} stations, "
            f"{stations_payload['stats']['bmu_lookup_count']} BMU keys, "
            f"{stations_payload['stats']['gsp_bmu_lookup_count']} GSP BMUs, {size_kb:.1f} KB)"
        )

    if do_grid:
        grid_payload = build_grid_lines(tolerance=args.tolerance)
        _atomic_write_json(grid_payload, OUTPUT_GRID_LINES_PATH, compact=True)
        size_kb = OUTPUT_GRID_LINES_PATH.stat().st_size / 1024
        print(
            f"Wrote {OUTPUT_GRID_LINES_PATH.relative_to(REPO_ROOT)} "
            f"({len(grid_payload['features'])} features, {size_kb:.1f} KB)"
        )

    if do_gsps:
        gsps_payload = build_gsps()
        _atomic_write_json(gsps_payload, OUTPUT_GSPS_PATH, compact=True)
        size_kb = OUTPUT_GSPS_PATH.stat().st_size / 1024
        print(
            f"Wrote {OUTPUT_GSPS_PATH.relative_to(REPO_ROOT)} "
            f"({gsps_payload['gsp_count']} GSPs, {size_kb:.1f} KB)"
        )

    if do_132kv:
        subtx_payload = build_subtransmission_132kv()
        _atomic_write_json(subtx_payload, OUTPUT_SUBTX_132KV_PATH, compact=True)
        size_kb = OUTPUT_SUBTX_132KV_PATH.stat().st_size / 1024
        print(
            f"Wrote {OUTPUT_SUBTX_132KV_PATH.relative_to(REPO_ROOT)} "
            f"({len(subtx_payload['features'])} features, {size_kb:.1f} KB)"
        )

    if do_primary:
        primary_payload = build_primary_substations()
        _atomic_write_json(primary_payload, OUTPUT_PRIMARY_SUBS_PATH, compact=True)
        size_kb = OUTPUT_PRIMARY_SUBS_PATH.stat().st_size / 1024
        print(
            f"Wrote {OUTPUT_PRIMARY_SUBS_PATH.relative_to(REPO_ROOT)} "
            f"({primary_payload['counts']['total']} substations, {size_kb:.1f} KB)"
        )

    if do_flow_model:
        if (REPO_ROOT / "data" / "etys" / "coordinates.csv").exists():
            if str(REPO_ROOT) not in sys.path:
                sys.path.insert(0, str(REPO_ROOT))
            from scripts.build_etys import build_etys_assets

            build_etys_assets()
        else:
            flow_payload = build_flow_model()
            _atomic_write_json(flow_payload, OUTPUT_FLOW_MODEL_PATH, compact=True)
            size_kb = OUTPUT_FLOW_MODEL_PATH.stat().st_size / 1024
            print(
                f"Wrote {OUTPUT_FLOW_MODEL_PATH.relative_to(REPO_ROOT)} "
                f"({len(flow_payload['buses'])} buses, {len(flow_payload['edges'])} corridors, {size_kb:.1f} KB)"
            )

    if do_islands:
        cache_dir = Path(args.island_cache_dir) if args.island_cache_dir else None
        islands_payload = build_island_grids(cache_dir=cache_dir)
        _atomic_write_json(islands_payload, OUTPUT_ISLANDS_PATH, compact=True)
        size_kb = OUTPUT_ISLANDS_PATH.stat().st_size / 1024
        print(
            f"Wrote {OUTPUT_ISLANDS_PATH.relative_to(REPO_ROOT)} "
            f"({len(islands_payload['features'])} features, {size_kb:.1f} KB)"
        )

    if do_gsp_regions:
        zpath = Path(args.gsp_regions_zip) if args.gsp_regions_zip else None
        gsp_reg_payload = build_gsp_regions(zip_path=zpath)
        _atomic_write_json(gsp_reg_payload, OUTPUT_GSP_REGIONS_PATH, compact=True)
        size_kb = OUTPUT_GSP_REGIONS_PATH.stat().st_size / 1024
        print(
            f"Wrote {OUTPUT_GSP_REGIONS_PATH.relative_to(REPO_ROOT)} "
            f"({gsp_reg_payload['count']} GSP catchments, {size_kb:.1f} KB)"
        )

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
