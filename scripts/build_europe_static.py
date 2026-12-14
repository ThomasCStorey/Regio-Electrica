#!/usr/bin/env python3
"""Offline pre-bake script for Phase 1 European Electricity Grid Map static GIS assets.

Generates:
- `site/static/europe_zones.geojson`: ~42 simplified European bidding zones
  (ENTSO-E / entsoe-py MIT polygons + GB from NESO DNO union + Ireland from OSM ODbL)
- `site/static/europe_borders.geojson`: Clean cross-border AC & subsea HVDC flow
  corridors linking European countries for measured physical flow (`cbpf`) animations.

Run offline with `.venv\\Scripts\\python.exe scripts/build_europe_static.py`.
"""

from __future__ import annotations

import json
import math
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests
from shapely.geometry import LineString, MultiPolygon, Polygon, mapping, shape
from shapely.geometry.polygon import orient as shapely_orient
from shapely.ops import unary_union

REPO_ROOT = Path(__file__).resolve().parent.parent
BOUNDARIES_PATH = REPO_ROOT / "site" / "static" / "boundaries.geojson"
OUT_ZONES_PATH = REPO_ROOT / "site" / "static" / "europe_zones.geojson"
OUT_BORDERS_PATH = REPO_ROOT / "site" / "static" / "europe_borders.geojson"

ENTSOE_GEO_RAW = (
    "https://raw.githubusercontent.com/EnergieID/entsoe-py/master/entsoe/geo/geojson"
)
HEADERS = {"User-Agent": "RegioElectricaBuilder/0.7 (+https://github.com)"}

# entsoe-py filename stem -> (zone_id matching Energy-Charts bzn, country_code, display name, sync_area)
ZONE_SPECS: dict[str, tuple[str, str, str, str]] = {
    "AT": ("AT", "at", "Austria", "CE"),
    "BE": ("BE", "be", "Belgium", "CE"),
    "BG": ("BG", "bg", "Bulgaria", "CE"),
    "CH": ("CH", "ch", "Switzerland", "CE"),
    "CZ": ("CZ", "cz", "Czechia", "CE"),
    "DE_LU": ("DE-LU", "de", "Germany / Luxembourg", "CE"),
    "DK_1": ("DK1", "dk", "West Denmark (DK1)", "CE"),
    "DK_2": ("DK2", "dk", "East Denmark (DK2)", "Nordic"),
    "EE": ("EE", "ee", "Estonia", "CE"),
    "ES": ("ES", "es", "Spain", "CE"),
    "FI": ("FI", "fi", "Finland", "Nordic"),
    "FR": ("FR", "fr", "France", "CE"),
    "GR": ("GR", "gr", "Greece", "CE"),
    "HR": ("HR", "hr", "Croatia", "CE"),
    "HU": ("HU", "hu", "Hungary", "CE"),
    "IT_CALA": ("IT-Calabria", "it", "Italy — Calabria", "CE"),
    "IT_CNOR": ("IT-Centre-North", "it", "Italy — Centre-North", "CE"),
    "IT_CSUD": ("IT-Centre-South", "it", "Italy — Centre-South", "CE"),
    "IT_NORD": ("IT-North", "it", "Italy — North", "CE"),
    "IT_SARD": ("IT-Sardinia", "it", "Italy — Sardinia", "CE"),
    "IT_SICI": ("IT-Sicily", "it", "Italy — Sicily", "CE"),
    "IT_SUD": ("IT-South", "it", "Italy — South", "CE"),
    "LT": ("LT", "lt", "Lithuania", "CE"),
    "LV": ("LV", "lv", "Latvia", "CE"),
    "NL": ("NL", "nl", "Netherlands", "CE"),
    "NO_1": ("NO1", "no", "East Norway (NO1)", "Nordic"),
    "NO_2": ("NO2", "no", "South Norway (NO2)", "Nordic"),
    "NO_3": ("NO3", "no", "Central Norway (NO3)", "Nordic"),
    "NO_4": ("NO4", "no", "North Norway (NO4)", "Nordic"),
    "NO_5": ("NO5", "no", "West Norway (NO5)", "Nordic"),
    "PL": ("PL", "pl", "Poland", "CE"),
    "PT": ("PT", "pt", "Portugal", "CE"),
    "RO": ("RO", "ro", "Romania", "CE"),
    "RS": ("RS", "rs", "Serbia", "CE"),
    "SE_1": ("SE1", "se", "North Sweden (SE1)", "Nordic"),
    "SE_2": ("SE2", "se", "North-Central Sweden (SE2)", "Nordic"),
    "SE_3": ("SE3", "se", "Central Sweden (SE3)", "Nordic"),
    "SE_4": ("SE4", "se", "South Sweden (SE4)", "Nordic"),
    "SI": ("SI", "si", "Slovenia", "CE"),
    "SK": ("SK", "sk", "Slovakia", "CE"),
}

# Major European country-to-country electrical borders (from_cc, to_cc, kind, curve_offset_deg)
# Every pair is oriented cleanly `from_cc -> to_cc` so measured Energy-Charts `cbpf`
# flow sign directly controls arrow & pulse animation direction.
BORDER_CORRIDORS: list[tuple[str, str, str, float]] = [
    # North Sea & Channel HVDC
    ("fr", "gb", "hvdc", -0.25),
    ("be", "gb", "hvdc", -0.2),
    ("nl", "gb", "hvdc", 0.2),
    ("no", "gb", "hvdc", -0.65),
    ("dk", "gb", "hvdc", 0.45),
    ("ie", "gb", "hvdc", 0.15),
    ("no", "de", "hvdc", -0.35),
    ("no", "nl", "hvdc", -0.55),
    ("no", "dk", "hvdc", 0.25),
    ("dk", "nl", "hvdc", -0.35),
    # Nordic & Baltic
    ("no", "se", "ac", 0.0),
    ("se", "fi", "ac", 0.15),
    ("no", "fi", "ac", 0.0),
    ("se", "dk", "ac", -0.15),
    ("se", "de", "hvdc", 0.25),
    ("se", "pl", "hvdc", 0.35),
    ("se", "lt", "hvdc", 0.3),
    ("fi", "ee", "hvdc", 0.2),
    ("ee", "lv", "ac", 0.0),
    ("lv", "lt", "ac", 0.0),
    ("lt", "pl", "hvdc", 0.0),
    # Core Western & Central Europe
    ("dk", "de", "ac", 0.0),
    ("nl", "de", "ac", 0.0),
    ("nl", "be", "ac", 0.0),
    ("be", "de", "hvdc", 0.0),
    ("fr", "be", "ac", 0.0),
    ("fr", "de", "ac", 0.0),
    ("fr", "ch", "ac", 0.0),
    ("fr", "it", "ac", 0.15),
    ("fr", "es", "ac", 0.15),
    ("es", "pt", "ac", 0.0),
    ("de", "ch", "ac", 0.0),
    ("de", "at", "ac", 0.0),
    ("de", "cz", "ac", 0.0),
    ("de", "pl", "ac", 0.0),
    ("ch", "at", "ac", 0.0),
    ("ch", "it", "ac", 0.0),
    ("at", "it", "ac", 0.0),
    ("at", "si", "ac", 0.0),
    ("at", "hu", "ac", 0.0),
    ("at", "cz", "ac", 0.0),
    ("it", "si", "ac", 0.0),
    ("it", "gr", "hvdc", -0.35),
    # Central & Eastern Europe
    ("pl", "cz", "ac", 0.0),
    ("pl", "sk", "ac", 0.0),
    ("cz", "sk", "ac", 0.0),
    ("sk", "hu", "ac", 0.0),
    ("hu", "ro", "ac", 0.0),
    ("hu", "hr", "ac", 0.0),
    ("hu", "rs", "ac", 0.0),
    ("si", "hr", "ac", 0.0),
    ("hr", "rs", "ac", 0.0),
    ("ro", "rs", "ac", 0.0),
    ("ro", "bg", "ac", 0.0),
    ("rs", "bg", "ac", 0.0),
    ("bg", "gr", "ac", 0.0),
]

# Anchor points for country-level flow lines (clean visual hubs near main load/grid centers)
COUNTRY_HUB_OVERRIDES: dict[str, tuple[float, float]] = {
    "gb": (-1.4, 52.8),
    "ie": (-7.7, 53.3),
    "fr": (2.3, 47.0),
    "de": (10.2, 51.2),
    "no": (8.5, 60.4),
    "se": (15.2, 59.5),
    "fi": (25.5, 61.8),
    "dk": (9.8, 55.8),
    "nl": (5.3, 52.2),
    "be": (4.5, 50.7),
    "es": (-3.5, 40.4),
    "pt": (-8.2, 39.6),
    "it": (11.5, 44.5),
    "ch": (8.2, 46.8),
    "at": (14.2, 47.6),
    "pl": (19.0, 52.0),
    "cz": (15.4, 49.8),
    "sk": (19.4, 48.7),
    "hu": (19.2, 47.2),
    "si": (14.8, 46.1),
    "hr": (16.0, 45.4),
    "rs": (20.8, 44.1),
    "ro": (24.8, 45.8),
    "bg": (25.2, 42.7),
    "gr": (22.4, 39.4),
    "ee": (25.2, 58.7),
    "lv": (24.6, 56.9),
    "lt": (23.9, 55.3),
}


def _round_geom_coords(geom_dict: dict[str, Any], decimals: int = 3) -> dict[str, Any]:
    def _rec(obj: Any) -> Any:
        if isinstance(obj, (list, tuple)):
            if obj and isinstance(obj[0], (int, float)):
                return [round(float(obj[0]), decimals), round(float(obj[1]), decimals)]
            return [_rec(item) for item in obj]
        return obj

    return {"type": geom_dict["type"], "coordinates": _rec(geom_dict["coordinates"])}


def _drop_tiny_islands(geom: Any, min_area: float = 0.008) -> Any:
    if isinstance(geom, Polygon):
        return geom
    if isinstance(geom, MultiPolygon):
        kept = [p for p in geom.geoms if p.area >= min_area]
        if not kept:
            kept = [max(geom.geoms, key=lambda p: p.area)]
        return kept[0] if len(kept) == 1 else MultiPolygon(kept)
    return geom


def _fetch_entsoe_zone(stem: str) -> tuple[str, dict[str, Any] | None]:
    url = f"{ENTSOE_GEO_RAW}/{stem}.geojson"
    try:
        r = requests.get(url, headers=HEADERS, timeout=30)
        r.raise_for_status()
        return stem, r.json()
    except Exception as exc:
        print(f"  Warning: failed to fetch {stem}.geojson ({exc})")
        return stem, None


def _build_gb_geometry() -> Any:
    b_geo = json.loads(BOUNDARIES_PATH.read_text(encoding="utf-8"))
    polys = [
        shape(f["geometry"]).buffer(0)
        for f in b_geo.get("features", [])
        if (f.get("properties") or {}).get("kind") == "dno_region"
    ]
    union = unary_union(polys).buffer(0.01).buffer(-0.01)
    return _drop_tiny_islands(union.simplify(0.035, preserve_topology=True), min_area=0.012)


def _orient_rfc7946(geom: Any) -> Any:
    """Enforce RFC 7946 §3.1.6 winding order (CCW exterior rings, CW holes)."""
    if isinstance(geom, Polygon):
        return shapely_orient(geom, sign=1.0)
    if isinstance(geom, MultiPolygon):
        return MultiPolygon([shapely_orient(p, sign=1.0) for p in geom.geoms])
    return geom


def _fetch_ireland_geometry() -> Any:
    """Fetch All-Island Ireland (IE-SEM: Republic of Ireland + Northern Ireland)."""
    try:
        r_sem = requests.get(f"{ENTSOE_GEO_RAW}/IE_SEM.geojson", headers=HEADERS, timeout=25)
        if r_sem.ok:
            data = r_sem.json()
            feats = data.get("features") if data.get("type") == "FeatureCollection" else [data]
            geoms = [shape(f["geometry"]).buffer(0) for f in feats if f.get("geometry")]
            if geoms:
                geom = unary_union(geoms)
                return _orient_rfc7946(_drop_tiny_islands(geom.simplify(0.035, preserve_topology=True), min_area=0.01))
    except Exception:
        pass

    # Fallback: Republic of Ireland + Northern Ireland box union from GBR
    url = "https://raw.githubusercontent.com/johan/world.geo.json/master/countries/IRL.geo.json"
    r = requests.get(url, headers=HEADERS, timeout=30)
    r.raise_for_status()
    data = r.json()
    feats = data.get("features") or []
    geoms = [shape(f["geometry"]).buffer(0) for f in feats]
    try:
        from shapely.geometry import box

        r_gbr = requests.get(
            "https://raw.githubusercontent.com/johan/world.geo.json/master/countries/GBR.geo.json",
            headers=HEADERS,
            timeout=30,
        )
        if r_gbr.ok:
            g_gbr = unary_union([shape(f["geometry"]).buffer(0) for f in (r_gbr.json().get("features") or [])])
            ni_part = g_gbr.intersection(box(-8.3, 54.0, -5.3, 55.4))
            if not ni_part.is_empty:
                geoms.append(ni_part)
    except Exception:
        pass
    geom = unary_union(geoms)
    return _orient_rfc7946(_drop_tiny_islands(geom.simplify(0.035, preserve_topology=True), min_area=0.01))


def _make_curved_line(
    p0: tuple[float, float], p1: tuple[float, float], offset_deg: float, steps: int = 12
) -> tuple[list[list[float]], list[float]]:
    x0, y0 = p0
    x1, y1 = p1
    mx, my = (x0 + x1) / 2.0, (y0 + y1) / 2.0
    dx, dy = x1 - x0, y1 - y0
    dist = math.hypot(dx, dy) or 1.0
    # Perpendicular control point for gentle quadratic Bezier arc
    cx = mx - (dy / dist) * offset_deg
    cy = my + (dx / dist) * offset_deg * 0.65

    coords: list[list[float]] = []
    for i in range(steps + 1):
        t = i / steps
        mt = 1.0 - t
        px = mt * mt * x0 + 2 * mt * t * cx + t * t * x1
        py = mt * mt * y0 + 2 * mt * t * cy + t * t * y1
        coords.append([round(px, 3), round(py, 3)])

    mid = coords[steps // 2]
    return coords, mid


def build_europe_static() -> tuple[dict[str, Any], dict[str, Any]]:
    print("Building European bidding zones & cross-border corridors...")
    zone_features: list[dict[str, Any]] = []

    with ThreadPoolExecutor(max_workers=10) as pool:
        results = list(pool.map(_fetch_entsoe_zone, ZONE_SPECS.keys()))

    for stem, gj in results:
        if not gj:
            continue
        zone_id, cc, name, sync_area = ZONE_SPECS[stem]
        feats = gj.get("features") if gj.get("type") == "FeatureCollection" else [gj]
        geoms = [shape(f["geometry"]).buffer(0) for f in feats if f.get("geometry")]
        if not geoms:
            continue
        geom = unary_union(geoms)
        # Clip overseas French territories (Guiana, Reunion, etc.) to European bounding box.
        if stem == "FR":
            from shapely.geometry import box

            geom = geom.intersection(box(-6.0, 41.0, 10.5, 52.0))
        elif stem == "ES":
            from shapely.geometry import box

            geom = geom.intersection(box(-10.0, 35.5, 5.0, 44.5))
        elif stem == "PT":
            from shapely.geometry import box

            geom = geom.intersection(box(-10.0, 36.5, -6.0, 42.5))
        elif stem == "NO_4":
            from shapely.geometry import box

            geom = geom.intersection(box(5.0, 64.5, 32.0, 71.5))

        geom = _orient_rfc7946(_drop_tiny_islands(geom.simplify(0.035, preserve_topology=True), min_area=0.01))
        if geom.is_empty:
            continue
        rep = geom.representative_point()
        zone_features.append(
            {
                "type": "Feature",
                "geometry": _round_geom_coords(mapping(geom), 3),
                "properties": {
                    "zone_id": zone_id,
                    "country_code": cc,
                    "name": name,
                    "sync_area": sync_area,
                    "center": [round(float(rep.x), 3), round(float(rep.y), 3)],
                },
            }
        )

    # Add GB from our official NESO DNO union
    if BOUNDARIES_PATH.exists():
        gb_geom = _orient_rfc7946(_build_gb_geometry())
        gb_rep = gb_geom.representative_point()
        zone_features.append(
            {
                "type": "Feature",
                "geometry": _round_geom_coords(mapping(gb_geom), 3),
                "properties": {
                    "zone_id": "GB",
                    "country_code": "gb",
                    "name": "Great Britain",
                    "sync_area": "GB",
                    "center": [round(float(gb_rep.x), 3), round(float(gb_rep.y), 3)],
                },
            }
        )

    # Add Ireland (IE-SEM)
    try:
        ie_geom = _fetch_ireland_geometry()
        ie_rep = ie_geom.representative_point()
        zone_features.append(
            {
                "type": "Feature",
                "geometry": _round_geom_coords(mapping(ie_geom), 3),
                "properties": {
                    "zone_id": "IE-SEM",
                    "country_code": "ie",
                    "name": "Ireland (SEM)",
                    "sync_area": "IE",
                    "center": [round(float(ie_rep.x), 3), round(float(ie_rep.y), 3)],
                },
            }
        )
    except Exception as exc:
        print(f"  Warning: could not fetch Ireland polygon ({exc})")

    zone_features.sort(key=lambda f: f["properties"]["zone_id"])

    # Build clean cross-border flow corridors between country hubs
    border_features: list[dict[str, Any]] = []
    for from_cc, to_cc, kind, offset in BORDER_CORRIDORS:
        p0 = COUNTRY_HUB_OVERRIDES.get(from_cc)
        p1 = COUNTRY_HUB_OVERRIDES.get(to_cc)
        if not p0 or not p1:
            continue
        coords, mid = _make_curved_line(p0, p1, offset)
        border_id = f"{from_cc.upper()}-{to_cc.upper()}"
        border_features.append(
            {
                "type": "Feature",
                "geometry": {"type": "LineString", "coordinates": coords},
                "properties": {
                    "id": border_id,
                    "from_cc": from_cc,
                    "to_cc": to_cc,
                    "kind": kind,
                    "label": f"{from_cc.upper()} ↔ {to_cc.upper()}",
                    "midpoint": mid,
                },
            }
        )

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    zones_payload = {
        "type": "FeatureCollection",
        "metadata": {
            "generated_utc": now_iso,
            "sources": ["entsoe-py (MIT)", "NESO Open Data (GB)", "Natural Earth (IE)"],
            "zone_count": len(zone_features),
        },
        "features": zone_features,
    }
    borders_payload = {
        "type": "FeatureCollection",
        "metadata": {
            "generated_utc": now_iso,
            "corridor_count": len(border_features),
        },
        "features": border_features,
    }
    return zones_payload, borders_payload


def _write_compact(payload: dict[str, Any], path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def main() -> int:
    zones, borders = build_europe_static()
    _write_compact(zones, OUT_ZONES_PATH)
    _write_compact(borders, OUT_BORDERS_PATH)
    print(
        f"Wrote {OUT_ZONES_PATH.relative_to(REPO_ROOT)} "
        f"({len(zones['features'])} zones, {OUT_ZONES_PATH.stat().st_size / 1024:.1f} KB)"
    )
    print(
        f"Wrote {OUT_BORDERS_PATH.relative_to(REPO_ROOT)} "
        f"({len(borders['features'])} borders, {OUT_BORDERS_PATH.stat().st_size / 1024:.1f} KB)"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
