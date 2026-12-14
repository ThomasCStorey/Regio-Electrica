#!/usr/bin/env python3
"""Offline pre-bake builder for European high-voltage supergrid & major power stations.

Generates two compact static assets into `site/static/` (never fetched during CI):
  1. `site/static/europe_grid.geojson`
     - European 380–750 kV AC supergrid backbone + subsea/terrestrial HVDC cables
       from PyPSA-Eur OpenStreetMap Prebuilt Network (Zenodo record 23896564, ODbL).
  2. `site/static/europe_stations.json`
     - ~1,200+ major European power stations (>= 100 MW, plus nuclear >= 50 MW)
       from WRI Global Power Plant Database (CC BY 4.0).

Pure Python 3.12+ standard library (uses iterative Douglas–Peucker simplification so
no heavy GIS dependency is required).
"""

from __future__ import annotations

import collections
import csv
import io
import json
import math
import re
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
STATIC_DIR = REPO_ROOT / "site" / "static"
CACHE_DIR = REPO_ROOT / ".cache_europe"

PYPSA_LINES_URL = "https://zenodo.org/api/records/23896564/files/lines.csv/content"
PYPSA_LINKS_URL = "https://zenodo.org/api/records/23896564/files/links.csv/content"
WRI_GPPD_URL = (
    "https://raw.githubusercontent.com/wri/global-power-plant-database/"
    "master/output_database/global_power_plant_database.csv"
)

EU_GRID_OUT = STATIC_DIR / "europe_grid.geojson"
EU_STATIONS_OUT = STATIC_DIR / "europe_stations.json"
EU_ZONES_PATH = STATIC_DIR / "europe_zones.geojson"
EU_BORDERS_PATH = STATIC_DIR / "europe_borders.geojson"

# ISO-3 -> ISO-2 mapping for our European map coverage
ISO3_TO_ISO2: dict[str, str] = {
    "AUT": "AT", "BEL": "BE", "BGR": "BG", "BIH": "BA", "CHE": "CH",
    "CYP": "CY", "CZE": "CZ", "DEU": "DE", "DNK": "DK", "ESP": "ES",
    "EST": "EE", "FIN": "FI", "FRA": "FR", "GBR": "GB", "GRC": "GR",
    "HRV": "HR", "HUN": "HU", "IRL": "IE", "ITA": "IT", "LTU": "LT",
    "LUX": "LU", "LVA": "LV", "MKD": "MK", "MLT": "MT", "MNE": "ME",
    "NLD": "NL", "NOR": "NO", "POL": "PL", "PRT": "PT", "ROU": "RO",
    "SRB": "RS", "SVK": "SK", "SVN": "SI", "SWE": "SE",
}

# Curated major stations absent from WRI GPPD (e.g. Malta & Crown Dependencies)
SUPPLEMENTAL_EU_STATIONS: list[list[Any]] = [
    ["MLT_DELIMARA", "Delimara Power Station", "MT", "gas", 530.0, 35.8295, 14.5565, 1992, "Enemalta / ElectroGas"],
    ["IOM_PULROSE", "Pulrose Power Station", "GB", "gas", 87.0, 54.1515, -4.5025, 2003, "Manx Utilities"],
    ["JE_LACOLLETTE", "La Collette Power Station", "FR", "oil", 140.0, 49.1748, -2.1045, 1966, "Jersey Electricity"],
    ["GG_VALE", "Vale Power Station", "FR", "oil", 86.0, 49.4865, -2.5210, 1960, "Guernsey Electricity"],
]

# Curated subsea interconnectors absent from PyPSA-Eur links.csv (AC subsea / island links)
SUPPLEMENTAL_EU_SUBSEA: list[dict[str, Any]] = [
    {
        "type": "Feature",
        "geometry": {
            "type": "LineString",
            "coordinates": [
                [14.725, 36.925],
                [14.610, 36.450],
                [14.435, 35.946],
            ],
        },
        "properties": {
            "kind": "eu_hvdc",
            "cable_type": "AC Subsea",
            "kv": 220,
            "p_nom_mw": 200,
            "name": "Malta–Sicily Interconnector",
            "route": "Ragusa (Sicily, IT) ↔ Magħtab (MT)",
        },
    },
    {
        "type": "Feature",
        "geometry": {
            "type": "LineString",
            "coordinates": [
                [-3.025, 53.857],
                [-3.520, 53.958],
                [-4.020, 54.052],
                [-4.496, 54.151],
            ],
        },
        "properties": {
            "kind": "eu_hvdc",
            "cable_type": "AC Subsea",
            "kv": 90,
            "p_nom_mw": 65,
            "name": "Isle of Man Interconnector",
            "route": "Bispham (GB) ↔ Douglas / Pulrose (IM)",
        },
    },
    {
        "type": "Feature",
        "geometry": {
            "type": "LineString",
            "coordinates": [
                [-1.480, 49.190],
                [-1.670, 49.258],
                [-1.880, 49.230],
                [-2.105, 49.177],
            ],
        },
        "properties": {
            "kind": "eu_hvdc",
            "cable_type": "AC Subsea",
            "kv": 90,
            "p_nom_mw": 290,
            "name": "Normandie 1–3 (France–Jersey)",
            "route": "Normandy (FR) ↔ Jersey (JE)",
        },
    },
    {
        "type": "Feature",
        "geometry": {
            "type": "LineString",
            "coordinates": [
                [-2.105, 49.177],
                [-2.201, 49.247],
                [-2.370, 49.360],
                [-2.521, 49.486],
            ],
        },
        "properties": {
            "kind": "eu_hvdc",
            "cable_type": "AC Subsea",
            "kv": 90,
            "p_nom_mw": 60,
            "name": "GJ1 (Jersey–Guernsey)",
            "route": "Jersey (JE) ↔ Guernsey (GG)",
        },
    },
]

# Major 400 kV AC MIBEL Spain–Portugal border tie-lines severed/absent in PyPSA-Eur lines.csv
SUPPLEMENTAL_EU_AC_400: list[list[list[float]]] = [
    # Cartelle / Fontefría (ES) <-> Lindoso / Ponte de Lima (PT) — Galicia–Minho 400 kV
    [[-8.065, 42.265], [-8.202, 41.870], [-8.584, 41.768]],
    [[-8.395, 42.185], [-8.555, 41.940], [-8.584, 41.768]],
    # Aldeadávila (ES) <-> Lagoaça / Pocinho / Armamar (PT) — Castile–Douro 400 kV
    [[-6.685, 41.211], [-6.742, 41.182], [-7.125, 41.132]],
    # Cedillo (ES) <-> Falagueira (PT) — Extremadura–Beira Baixa 400 kV
    [[-7.492, 39.660], [-7.558, 39.648], [-7.825, 39.505]],
    # Brovales / Almaraz (ES) <-> Alqueva / Pegões (PT) — Extremadura–Alentejo 400 kV
    [[-6.678, 38.352], [-7.120, 38.280], [-7.495, 38.202]],
]

WRI_FUEL_MAP: dict[str, str] = {
    "Nuclear": "nuclear",
    "Wind": "wind",
    "Solar": "solar",
    "Hydro": "hydro",
    "Gas": "gas",
    "Coal": "coal",
    "Petcoke": "coal",
    "Biomass": "biomass",
    "Waste": "biomass",
    "Geothermal": "geothermal",
    "Oil": "oil",
    "Storage": "other",
    "Cogeneration": "gas",
    "Wave and Tidal": "hydro",
    "Other": "other",
}


def download_cached(url: str, filename: str) -> Path:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    target = CACHE_DIR / filename
    if target.exists() and target.stat().st_size > 1024:
        return target
    print(f"Downloading {filename} from {url} ...")
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "Mozilla/5.0 RegioElectrica/1.0 (+https://github.com)"},
    )
    with urllib.request.urlopen(req, timeout=120) as resp:
        data = resp.read()
    target.write_bytes(data)
    print(f"  Cached {filename} ({len(data) / 1e6:.2f} MB)")
    return target


def _perp_dist(p: list[float], a: list[float], b: list[float]) -> float:
    dx = b[0] - a[0]
    dy = b[1] - a[1]
    denom = dx * dx + dy * dy
    if denom < 1e-12:
        return math.hypot(p[0] - a[0], p[1] - a[1])
    t = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / denom))
    return math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy))


def simplify_rdp(coords: list[list[float]], tol: float) -> list[list[float]]:
    """Iterative Ramer–Douglas–Peucker polyline simplification."""
    n = len(coords)
    if n <= 2:
        return coords
    keep = [False] * n
    keep[0] = True
    keep[n - 1] = True
    stack = [(0, n - 1)]
    while stack:
        s, e = stack.pop()
        max_d = -1.0
        idx = -1
        a, b = coords[s], coords[e]
        for i in range(s + 1, e):
            d = _perp_dist(coords[i], a, b)
            if d > max_d:
                max_d = d
                idx = i
        if max_d > tol and idx != -1:
            keep[idx] = True
            stack.append((s, idx))
            stack.append((idx, e))
    return [coords[i] for i in range(n) if keep[i]]


def parse_wkt_linestring(wkt: str) -> list[list[float]]:
    """Parse WKT LINESTRING / MULTILINESTRING (including Z) into [[lon, lat], ...]."""
    text = (wkt or "").strip().strip("'\"")
    if not text:
        return []
    # Match every coordinate group inside parentheses, picking the longest part if MULTILINESTRING.
    groups = re.findall(r"\(([^()]+)\)", text)
    best_pts: list[list[float]] = []
    for grp in groups:
        pts: list[list[float]] = []
        for pair in grp.split(","):
            parts = pair.strip().split()
            if len(parts) >= 2:
                try:
                    pts.append([float(parts[0]), float(parts[1])])
                except ValueError:
                    continue
        if len(pts) > len(best_pts):
            best_pts = pts
    return best_pts


def in_europe_bbox(coords: list[list[float]]) -> bool:
    if len(coords) < 2:
        return False
    mx = sum(p[0] for p in coords) / len(coords)
    my = sum(p[1] for p in coords) / len(coords)
    return -11.5 <= mx <= 35.2 and 34.4 <= my <= 71.5


def build_europe_grid() -> dict[str, Any]:
    """Pre-bake simplified European 380–750 kV AC supergrid & HVDC links into GeoJSON."""
    lines_csv = download_cached(PYPSA_LINES_URL, "pypsa_lines.csv")
    links_csv = download_cached(PYPSA_LINKS_URL, "pypsa_links.csv")

    ac_400_parts: list[list[list[float]]] = []
    ac_220_parts: list[list[list[float]]] = []
    hvdc_features: list[dict[str, Any]] = []

    # 1. Operational 380–750 kV AC Supergrid backbone from PyPSA-Eur `lines.csv`
    csv.field_size_limit(10 * 1024 * 1024)
    with lines_csv.open("r", encoding="utf-8", errors="replace", newline="") as fh:
        reader = csv.DictReader(fh, quotechar="'")
        for row in reader:
            if str(row.get("under_construction") or "").strip().lower() in ("t", "true", "1"):
                continue
            try:
                kv = float(row.get("voltage") or 0)
            except ValueError:
                continue
            if kv < 380:
                continue
            pts = parse_wkt_linestring(row.get("geometry") or "")
            if not in_europe_bbox(pts):
                continue
            # Simplify aggressively to keep continental backbone super lean (~250 KB)
            simp = simplify_rdp(pts, tol=0.05)
            if len(simp) < 2:
                continue
            # Drop ultra-short substation busbar stubs (< 8 km)
            span = math.hypot((simp[-1][0] - simp[0][0]) * 0.65, simp[-1][1] - simp[0][1])
            if span < 0.06 and len(simp) == 2:
                continue
            rounded = [[round(p[0], 3), round(p[1], 3)] for p in simp]
            if kv >= 380:
                ac_400_parts.append(rounded)
            else:
                ac_220_parts.append(rounded)

    # 2. Operational European HVDC cables (subsea & terrestrial) from `links.csv`
    with links_csv.open("r", encoding="utf-8", errors="replace", newline="") as fh:
        reader = csv.DictReader(fh, quotechar="'")
        for row in reader:
            if str(row.get("under_construction") or "").strip().lower() in ("t", "true", "1"):
                continue
            try:
                p_nom = float(row.get("p_nom") or 0)
                kv = float(row.get("voltage") or 0)
            except ValueError:
                p_nom, kv = 0.0, 0.0
            pts = parse_wkt_linestring(row.get("geometry") or "")
            if not in_europe_bbox(pts):
                continue
            simp = simplify_rdp(pts, tol=0.025)
            if len(simp) < 2:
                continue
            span = math.hypot((simp[-1][0] - simp[0][0]) * 0.65, simp[-1][1] - simp[0][1])
            if span < 0.08 and len(simp) == 2:
                continue
            rounded = [[round(p[0], 3), round(p[1], 3)] for p in simp]
            hvdc_features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "LineString", "coordinates": rounded},
                    "properties": {
                        "kind": "eu_hvdc",
                        "kv": int(round(kv)) if kv > 0 else 400,
                        "p_nom_mw": int(round(p_nom)) if p_nom > 0 else None,
                    },
                }
            )

    features: list[dict[str, Any]] = []
    ac_400_parts.extend(SUPPLEMENTAL_EU_AC_400)
    if ac_400_parts:
        features.append(
            {
                "type": "Feature",
                "geometry": {"type": "MultiLineString", "coordinates": ac_400_parts},
                "properties": {"kind": "eu_400kv", "kv": 400, "segments": len(ac_400_parts)},
            }
        )
    features.extend(hvdc_features)
    features.extend(SUPPLEMENTAL_EU_SUBSEA)

    payload = {
        "type": "FeatureCollection",
        "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "PyPSA-Eur Prebuilt OSM Electricity Network (Zenodo 23896564, ODbL)",
        "stats": {
            "ac_400kv_segments": len(ac_400_parts),
            "hvdc_links": len(hvdc_features) + len(SUPPLEMENTAL_EU_SUBSEA),
        },
        "features": features,
    }
    EU_GRID_OUT.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(
        f"Wrote {EU_GRID_OUT.name}: {len(ac_400_parts)} 380–750 kV AC lines + "
        f"{len(hvdc_features)} HVDC cables ({EU_GRID_OUT.stat().st_size / 1024:.1f} KB)"
    )
    return payload


def build_europe_stations() -> dict[str, Any]:
    """Pre-bake major European power stations (>= 100 MW, nuclear >= 50 MW) from WRI GPPD."""
    gppd_csv = download_cached(WRI_GPPD_URL, "wri_gppd.csv")

    items: list[list[Any]] = []
    country_fuel_cap: dict[str, dict[str, float]] = collections.defaultdict(
        lambda: collections.defaultdict(float)
    )
    by_fuel: collections.Counter[str] = collections.Counter()

    with gppd_csv.open("r", encoding="utf-8", errors="replace", newline="") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            iso3 = str(row.get("country") or "").strip().upper()
            cc = ISO3_TO_ISO2.get(iso3)
            if not cc:
                continue
            try:
                cap = float(row.get("capacity_mw") or 0)
                lat = float(row.get("latitude") or 0)
                lon = float(row.get("longitude") or 0)
            except ValueError:
                continue
            if not (-11.5 <= lon <= 35.2 and 34.4 <= lat <= 71.5):
                continue

            raw_fuel = str(row.get("primary_fuel") or "Other").strip()
            fuel = WRI_FUEL_MAP.get(raw_fuel, "other")

            # Accumulate total known fleet capacity per (country, fuel) across ALL plants
            # so live output capacity-factor scaling is accurate even for smaller plants
            if cap > 0:
                country_fuel_cap[cc][fuel] += cap

            # Keep major utility-scale plants for map display (keeps file lean & clean):
            #   - All Nuclear >= 50 MW
            #   - Wind / Solar >= 80 MW
            #   - All other fuels >= 120 MW
            min_cap = 50.0 if fuel == "nuclear" else (80.0 if fuel in ("wind", "solar") else 120.0)
            if cap < min_cap:
                continue

            pid = str(row.get("gppd_idnr") or f"{cc}_{len(items)}").strip()
            name = re.sub(r"\s+", " ", str(row.get("name") or pid).strip())
            year_raw = str(row.get("commissioning_year") or "").strip()
            try:
                year = int(round(float(year_raw))) if year_raw else None
            except ValueError:
                year = None
            owner = re.sub(r"\s+", " ", str(row.get("owner") or "").strip())[:48]

            # Compact array: [id, name, cc, fuel, cap_mw, lat, lon, year, owner]
            items.append([pid, name, cc, fuel, round(cap, 1), round(lat, 4), round(lon, 4), year, owner])
            by_fuel[fuel] += 1

    for sup in SUPPLEMENTAL_EU_STATIONS:
        items.append(sup)
        country_fuel_cap[sup[2]][sup[3]] += float(sup[4])
        by_fuel[sup[3]] += 1

    # Sort descending by capacity so largest stations render nicely on top/in search
    items.sort(key=lambda r: -r[4])

    fleet_caps = {
        cc: {f: round(val, 1) for f, val in fdict.items() if val > 0}
        for cc, fdict in sorted(country_fuel_cap.items())
    }

    payload = {
        "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "source": "WRI Global Power Plant Database (CC BY 4.0)",
        "count": len(items),
        "by_fuel": dict(by_fuel),
        "fields": ["id", "name", "cc", "fuel", "cap_mw", "lat", "lon", "year", "owner"],
        "fleet_capacity_mw": fleet_caps,
        "items": items,
    }
    EU_STATIONS_OUT.write_text(json.dumps(payload, separators=(",", ":")), encoding="utf-8")
    print(
        f"Wrote {EU_STATIONS_OUT.name}: {len(items)} major European power stations "
        f"({EU_STATIONS_OUT.stat().st_size / 1024:.1f} KB) | {dict(by_fuel)}"
    )
    return payload


def ensure_cyprus_malta_zones() -> None:
    """Idempotently ensure Cyprus (CY) and Malta (MT) exist in europe_zones.geojson & europe_borders.geojson."""
    if EU_ZONES_PATH.exists():
        z_data = json.loads(EU_ZONES_PATH.read_text(encoding="utf-8"))
        feats = z_data.get("features") or []
        existing = {f.get("properties", {}).get("zone_id") for f in feats}
        added = []
        if "CY" not in existing:
            feats.append(
                {
                    "type": "Feature",
                    "geometry": {
                        "type": "Polygon",
                        "coordinates": [list(reversed([
                            [32.273, 35.095], [32.432, 35.043], [32.558, 35.192],
                            [32.918, 35.337], [33.320, 35.341], [33.710, 35.378],
                            [34.122, 35.515], [34.590, 35.695], [34.482, 35.565],
                            [34.060, 35.360], [33.942, 35.125], [34.085, 34.962],
                            [33.890, 34.970], [33.635, 34.918], [33.425, 34.775],
                            [33.040, 34.672], [32.992, 34.572], [32.655, 34.668],
                            [32.405, 34.762], [32.273, 35.095],
                        ]))],
                    },
                    "properties": {
                        "zone_id": "CY",
                        "country_code": "cy",
                        "name": "Cyprus",
                        "sync_area": "Isolated",
                        "center": [33.32, 35.08],
                    },
                }
            )
            added.append("CY")
        if "MT" not in existing:
            feats.append(
                {
                    "type": "Feature",
                    "geometry": {
                        "type": "MultiPolygon",
                        "coordinates": [
                            [list(reversed([
                                [14.336, 35.986], [14.432, 35.955], [14.518, 35.902],
                                [14.576, 35.840], [14.545, 35.806], [14.455, 35.812],
                                [14.365, 35.855], [14.325, 35.925], [14.336, 35.986],
                            ]))],
                            [list(reversed([
                                [14.185, 36.058], [14.268, 36.078], [14.325, 36.040],
                                [14.275, 36.012], [14.198, 36.022], [14.185, 36.058],
                            ]))],
                        ],
                    },
                    "properties": {
                        "zone_id": "MT",
                        "country_code": "mt",
                        "name": "Malta",
                        "sync_area": "CE",
                        "center": [14.44, 35.89],
                    },
                }
            )
            added.append("MT")
        if added:
            feats.sort(key=lambda f: str(f.get("properties", {}).get("zone_id") or ""))
            z_data["features"] = feats
            if isinstance(z_data.get("metadata"), dict):
                z_data["metadata"]["zone_count"] = len(feats)
            EU_ZONES_PATH.write_text(json.dumps(z_data, separators=(",", ":")), encoding="utf-8")
            print(f"Added {', '.join(added)} to {EU_ZONES_PATH.name} (total {len(feats)} zones)")

    if EU_BORDERS_PATH.exists():
        b_data = json.loads(EU_BORDERS_PATH.read_text(encoding="utf-8"))
        b_feats = b_data.get("features") or []
        if not any(f.get("properties", {}).get("id") == "IT-MT" for f in b_feats):
            b_feats.append(
                {
                    "type": "Feature",
                    "geometry": {
                        "type": "LineString",
                        "coordinates": [[14.725, 36.925], [14.585, 36.410], [14.44, 35.89]],
                    },
                    "properties": {
                        "id": "IT-MT",
                        "from_cc": "it",
                        "to_cc": "mt",
                        "kind": "hvdc",
                        "label": "IT ↔ MT",
                        "midpoint": [14.585, 36.41],
                    },
                }
            )
            b_data["features"] = b_feats
            if isinstance(b_data.get("metadata"), dict):
                b_data["metadata"]["corridor_count"] = len(b_feats)
            EU_BORDERS_PATH.write_text(json.dumps(b_data, separators=(",", ":")), encoding="utf-8")
            print(f"Added IT-MT subsea border to {EU_BORDERS_PATH.name} (total {len(b_feats)} borders)")


if __name__ == "__main__":
    ensure_cyprus_malta_zones()
    build_europe_grid()
    build_europe_stations()
