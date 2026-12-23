#!/usr/bin/env python3
"""Offline Network Geometry & Topology Harmonizer for Regio Electrica.

Unifies OpenStreetMap power lines (`grid_lines.geojson`, `subtransmission_132kv.geojson`),
ETYS / GSP / BSP substation nodes, and GB power stations (`stations.json`) into one
visually and topologically seamless network model:

  1. Prunes disconnected internal substation-yard busbar scraps (< 550 m inside a
     substation compound) that previously floated around hubs like Hunterston East.
  2. Extends true dangling line endpoints (which in OSM stop at substation perimeter
     fences 50-750 m from the node icon) cleanly into the exact center of their
     visible substation node (`ETYS`, `GSP`, or standalone `132 kV BSP`) by appending
     a neat busbar lead-in vertex — preserving all real overhead pylon positions.
  3. Generates `site/static/station_spurs.geojson` linking all 264 GB power stations
     to their true grid-connection substation (ETYS bus, GSP, or adjacent 132 kV BSP)
     so every generator visibly injects into (or charges from) the grid.

Idempotent and Python 3.12+ standard-library only. Run BEFORE `scripts/build_etys.py`
so `flow_model.json` animated flow projections use the harmonized line geometry.
"""

from __future__ import annotations

import json
import math
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
STATIC_DIR = REPO_ROOT / "site" / "static"

GRID_LINES_PATH = STATIC_DIR / "grid_lines.geojson"
SUBTX_132KV_PATH = STATIC_DIR / "subtransmission_132kv.geojson"
ETYS_SUBS_PATH = STATIC_DIR / "etys_substations.json"
GSPS_PATH = STATIC_DIR / "gsps.json"
PRIMARY_SUBS_PATH = STATIC_DIR / "primary_substations.json"
STATIONS_PATH = STATIC_DIR / "stations.json"
FLOW_MODEL_PATH = STATIC_DIR / "flow_model.json"
BOUNDARIES_PATH = STATIC_DIR / "boundaries.geojson"
STATION_SPURS_OUT = STATIC_DIR / "station_spurs.geojson"
OVERRIDES_PATH = REPO_ROOT / "data" / "etys" / "coord_overrides.json"
OSM_ALIGNED_OUT = REPO_ROOT / "data" / "etys" / "osm_aligned_coords.json"


def dist_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    cos_lat = max(0.35, math.cos(math.radians((lat1 + lat2) * 0.5)))
    return math.hypot((lat1 - lat2) * 111.32, (lon1 - lon2) * 111.32 * cos_lat)


def polyline_length_km(coords: list[list[float]]) -> float:
    total = 0.0
    for i in range(len(coords) - 1):
        total += dist_km(coords[i][1], coords[i][0], coords[i + 1][1], coords[i + 1][0])
    return total


def _polyline_dedup_sig(coords: list[list[float]]) -> tuple[float, ...]:
    """Bidirectional canonical geometry signature (~80 m tolerance) for duplicate detection."""
    p0 = coords[0]
    pm = coords[len(coords) // 2]
    p1 = coords[-1]
    fwd = (
        round(float(p0[0]), 3),
        round(float(p0[1]), 3),
        round(float(pm[0]), 3),
        round(float(pm[1]), 3),
        round(float(p1[0]), 3),
        round(float(p1[1]), 3),
    )
    rev = (
        round(float(p1[0]), 3),
        round(float(p1[1]), 3),
        round(float(pm[0]), 3),
        round(float(pm[1]), 3),
        round(float(p0[0]), 3),
        round(float(p0[1]), 3),
    )
    return min(fwd, rev)


def _point_to_seg_proj_km(
    lat: float, lon: float, alat: float, alon: float, blat: float, blon: float
) -> tuple[float, float, float]:
    """Return (dist_km, proj_lat, proj_lon) from (lat, lon) onto segment (a->b)."""
    cos_lat = max(0.35, math.cos(math.radians(lat)))
    dx = (blon - alon) * cos_lat
    dy = blat - alat
    seg_sq = dx * dx + dy * dy
    if seg_sq < 1e-12:
        t = 0.0
    else:
        t = (((lon - alon) * cos_lat) * dx + (lat - alat) * dy) / seg_sq
        t = max(0.0, min(1.0, t))
    plat = alat + t * (blat - alat)
    plon = alon + t * (blon - alon)
    return dist_km(lat, lon, plat, plon), plat, plon


def _build_endpoint_grid(
    all_lines: list[list[list[float]]], cell_deg: float = 0.002
) -> dict[tuple[int, int], list[tuple[int, int, float, float]]]:
    """Spatial hash of all polyline endpoints for fast O(1) degree/dangling checks."""
    grid: dict[tuple[int, int], list[tuple[int, int, float, float]]] = {}
    for li, ls in enumerate(all_lines):
        if len(ls) < 2:
            continue
        for end_idx, pt in ((0, ls[0]), (-1, ls[-1])):
            lon, lat = float(pt[0]), float(pt[1])
            cx, cy = int(math.floor(lon / cell_deg)), int(math.floor(lat / cell_deg))
            grid.setdefault((cx, cy), []).append((li, end_idx, lat, lon))
    return grid


def _is_dangling_endpoint(
    li: int,
    lat: float,
    lon: float,
    ep_grid: dict[tuple[int, int], list[tuple[int, int, float, float]]],
    connect_km: float = 0.04,
    cell_deg: float = 0.002,
) -> bool:
    """Return True if no OTHER polyline has an endpoint within `connect_km`."""
    cx, cy = int(math.floor(lon / cell_deg)), int(math.floor(lat / cell_deg))
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for oli, _oend, olat, olon in ep_grid.get((cx + dx, cy + dy), ()):
                if oli == li:
                    continue
                if dist_km(lat, lon, olat, olon) <= connect_km:
                    return False
    return True


def _nearest_node(
    lat: float,
    lon: float,
    nodes: list[dict[str, Any]],
    max_km: float,
    prefer_min_kv: int | None = None,
) -> tuple[dict[str, Any] | None, float]:
    best = None
    best_d = max_km
    best_pref = None
    best_pref_d = max_km

    for n in nodes:
        if abs(lat - n["lat"]) > max_km / 90.0 or abs(lon - n["lon"]) > max_km / 50.0:
            continue
        d = dist_km(lat, lon, n["lat"], n["lon"])
        if d <= best_d:
            best_d = d
            best = n
        if prefer_min_kv is not None and n.get("kv", 0) >= prefer_min_kv and d <= best_pref_d:
            best_pref_d = d
            best_pref = n

    if best_pref is not None and (best is None or best_pref_d <= best_d + 0.35):
        return best_pref, best_pref_d
    return best, best_d


def load_visible_nodes() -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
    """Load unified visible transmission hubs (GSPs + non-GSP ETYS) and standalone BSPs."""
    gsps = json.loads(GSPS_PATH.read_text(encoding="utf-8")).get("gsps", [])
    etys = json.loads(ETYS_SUBS_PATH.read_text(encoding="utf-8")).get("sites", [])
    prims = json.loads(PRIMARY_SUBS_PATH.read_text(encoding="utf-8")).get("items", [])

    etys_by_id = {e["id"]: e for e in etys}
    tx_hubs: list[dict[str, Any]] = []

    # 1. All GSPs (these are always visible as magenta diamonds; inherit ETYS max_kv if linked)
    for g in gsps:
        if not isinstance(g.get("lat"), (int, float)) or not isinstance(g.get("lon"), (int, float)):
            continue
        es = etys_by_id.get(g.get("etys_site_id") or "")
        tx_hubs.append(
            {
                "id": g["id"],
                "name": g.get("name") or g["id"],
                "kind": "gsp",
                "etys_site_id": g.get("etys_site_id"),
                "lat": float(g["lat"]),
                "lon": float(g["lon"]),
                "kv": int(es["max_kv"]) if es else 132,
            }
        )

    # 2. All non-GSP ETYS transmission substations (visible as blue/violet/teal hexes)
    for e in etys:
        if e.get("is_gsp"):
            continue
        if not isinstance(e.get("lat"), (int, float)) or not isinstance(e.get("lon"), (int, float)):
            continue
        tx_hubs.append(
            {
                "id": e["id"],
                "name": e.get("name") or e["id"],
                "kind": "etys",
                "etys_site_id": e["id"],
                "lat": float(e["lat"]),
                "lon": float(e["lon"]),
                "kv": int(e.get("max_kv") or 132),
            }
        )

    # 3. Standalone 132 kV BSPs (> 0.75 km from any GSP/ETYS hub — matches layers.js dedup!)
    standalone_bsps: list[dict[str, Any]] = []
    for row in prims:
        if row[2] != "bsp":
            continue
        lat, lon = float(row[8]), float(row[9])
        near_tx = False
        for h in tx_hubs:
            if abs(lat - h["lat"]) < 0.01 and abs(lon - h["lon"]) < 0.016:
                if dist_km(lat, lon, h["lat"], h["lon"]) <= 0.75:
                    near_tx = True
                    break
        if not near_tx:
            standalone_bsps.append(
                {
                    "id": int(row[0]),
                    "name": str(row[1]),
                    "kind": "bsp",
                    "lat": lat,
                    "lon": lon,
                    "kv": int(row[3] or 132),
                    "gsp_id": row[6],
                }
            )

    all_nodes = tx_hubs + standalone_bsps
    return tx_hubs, standalone_bsps, all_nodes


def harmonize_grid_lines(tx_hubs: list[dict[str, Any]]) -> dict[str, int]:
    """Prune floating internal switchyard scraps & snap dangling 400/275/HVDC endpoints into hubs."""
    payload = json.loads(GRID_LINES_PATH.read_text(encoding="utf-8"))
    features = payload.get("features", [])

    # Collect all 400/275/domestic-HVDC polylines to compute endpoint connectivity
    indexed_lines: list[list[list[float]]] = []
    line_refs: list[tuple[int, int]] = []  # (feat_idx, part_idx)
    for fi, feat in enumerate(features):
        props = feat.get("properties") or {}
        layer = props.get("layer")
        hvdc_kind = props.get("hvdc_kind")
        if layer == "construction" or hvdc_kind in ("interconnector", "subsea_ac"):
            continue
        geom = feat.get("geometry") or {}
        if geom.get("type") == "LineString":
            indexed_lines.append(geom["coordinates"])
            line_refs.append((fi, 0))
        elif geom.get("type") == "MultiLineString":
            for pi, part in enumerate(geom["coordinates"]):
                indexed_lines.append(part)
                line_refs.append((fi, pi))

    ep_grid = _build_endpoint_grid(indexed_lines)

    stats = {
        "dups_removed": 0,
        "scraps_pruned": 0,
        "endpoints_snapped": 0,
        "gaps_healed": 0,
        "tjuncs_snapped": 0,
        "ic_landfalls_snapped": 0,
    }
    seen_sigs: set[tuple[str, tuple[float, ...]]] = set()
    kept_records: list[tuple[int, str, list[list[float]]]] = []

    # First pass: deduplicate & prune internal switchyard scraps
    surviving_raw: list[tuple[int, str, list[list[float]]]] = []
    for li, (fi, _pi) in enumerate(line_refs):
        coords = [list(pt) for pt in indexed_lines[li]]
        if len(coords) < 2:
            continue
        props = features[fi].get("properties") or {}
        layer = str(props.get("layer") or "")
        seg_len = polyline_length_km(coords)

        # 0. Drop exact / near-identical duplicate polylines (e.g. double-drawn 400 kV lines)
        sig = (layer, _polyline_dedup_sig(coords))
        if sig in seen_sigs:
            stats["dups_removed"] += 1
            continue
        seen_sigs.add(sig)

        s_lat, s_lon = coords[0][1], coords[0][0]
        e_lat, e_lon = coords[-1][1], coords[-1][0]
        s_dang = _is_dangling_endpoint(li, s_lat, s_lon, ep_grid)
        e_dang = _is_dangling_endpoint(li, e_lat, e_lon, ep_grid)

        s_node, s_dist = _nearest_node(s_lat, s_lon, tx_hubs, max_km=0.85, prefer_min_kv=275)
        e_node, e_dist = _nearest_node(e_lat, e_lon, tx_hubs, max_km=0.85, prefer_min_kv=275)

        # 1. Prune short disconnected switchyard busbar scraps or floating micro-stubs
        if seg_len < 0.55 and s_node and e_node and s_node["id"] == e_node["id"]:
            stats["scraps_pruned"] += 1
            continue
        if seg_len < 0.35 and (s_dang and e_dang) and (s_node or e_node):
            stats["scraps_pruned"] += 1
            continue
        if seg_len < 0.28 and s_dang and e_dang:
            stats["scraps_pruned"] += 1
            continue
        if seg_len < 0.25 and (s_dang or e_dang) and ((s_node and s_dist < 0.45) or (e_node and e_dist < 0.45)):
            stats["scraps_pruned"] += 1
            continue

        surviving_raw.append((fi, layer, coords))

    # Rebuild endpoint grid on surviving lines so endpoints exposed by dedup/scrap pruning snap cleanly
    ep_grid_surv = _build_endpoint_grid([rec[2] for rec in surviving_raw])
    for si, (fi, layer, coords) in enumerate(surviving_raw):
        s_lat, s_lon = coords[0][1], coords[0][0]
        e_lat, e_lon = coords[-1][1], coords[-1][0]
        s_dang = _is_dangling_endpoint(si, s_lat, s_lon, ep_grid_surv)
        e_dang = _is_dangling_endpoint(si, e_lat, e_lon, ep_grid_surv)
        s_node, s_dist = _nearest_node(s_lat, s_lon, tx_hubs, max_km=0.85, prefer_min_kv=275)
        e_node, e_dist = _nearest_node(e_lat, e_lon, tx_hubs, max_km=0.85, prefer_min_kv=275)

        # 2. Extend dangling terminal cleanly into its substation hub center
        if s_dang and s_node and 0.015 < s_dist <= 0.85:
            coords.insert(0, [round(s_node["lon"], 5), round(s_node["lat"], 5)])
            stats["endpoints_snapped"] += 1
        if e_dang and e_node and 0.015 < e_dist <= 0.85:
            coords.append([round(e_node["lon"], 5), round(e_node["lat"], 5)])
            stats["endpoints_snapped"] += 1

        kept_records.append((fi, layer, coords))

    # 3. Heal broken same-voltage gaps (<= 0.65 km) between facing dangling tips & snap T-junctions (<= 0.35 km)
    kept_coords_only = [rec[2] for rec in kept_records]
    ep_grid2 = _build_endpoint_grid(kept_coords_only, cell_deg=0.002)
    dangling_tips: list[tuple[int, int, str, float, float]] = []
    for idx_k, (_fi, layer, coords) in enumerate(kept_records):
        if layer not in ("400kv", "275kv", "hvdc"):
            continue
        for end_idx in (0, -1):
            pt = coords[end_idx]
            lat, lon = float(pt[1]), float(pt[0])
            if _is_dangling_endpoint(idx_k, lat, lon, ep_grid2, connect_km=0.04):
                dangling_tips.append((idx_k, end_idx, layer, lat, lon))

    # Pair closest same-voltage dangling tips within 0.65 km (not already snapped to a hub)
    gap_pairs: list[tuple[float, int, int]] = []
    for i in range(len(dangling_tips)):
        ki, _ei, lay_i, lati, loni = dangling_tips[i]
        for j in range(i + 1, len(dangling_tips)):
            kj, _ej, lay_j, latj, lonj = dangling_tips[j]
            if ki == kj or lay_i != lay_j:
                continue
            if abs(lati - latj) > 0.01 or abs(loni - lonj) > 0.015:
                continue
            d = dist_km(lati, loni, latj, lonj)
            if 0.03 < d <= 0.65:
                gap_pairs.append((d, i, j))
    gap_pairs.sort(key=lambda t: t[0])

    used_tips: set[int] = set()
    for _d, i, j in gap_pairs:
        if i in used_tips or j in used_tips:
            continue
        ki, ei, _lay, lati, loni = dangling_tips[i]
        kj, ej, _lay2, latj, lonj = dangling_tips[j]
        # Connect tip j cleanly into tip i's exact endpoint
        target_pt = [round(loni, 5), round(lati, 5)]
        if ej == 0:
            kept_records[kj][2].insert(0, target_pt)
        else:
            kept_records[kj][2].append(target_pt)
        used_tips.add(i)
        used_tips.add(j)
        stats["gaps_healed"] += 1

    # Snap remaining dangling tips onto any nearby passing same-voltage line (<= 0.35 km T-junction)
    for ti, (ki, ei, lay_i, lati, loni) in enumerate(dangling_tips):
        if ti in used_tips:
            continue
        best_d = 0.35
        best_pt: tuple[float, float] | None = None
        already_touching = False
        for kj, (_fj, lay_j, c_j) in enumerate(kept_records):
            if kj == ki or lay_j != lay_i:
                continue
            for seg_i in range(len(c_j) - 1):
                alat, alon = float(c_j[seg_i][1]), float(c_j[seg_i][0])
                blat, blon = float(c_j[seg_i + 1][1]), float(c_j[seg_i + 1][0])
                if (
                    lati < min(alat, blat) - 0.005
                    or lati > max(alat, blat) + 0.005
                    or loni < min(alon, blon) - 0.008
                    or loni > max(alon, blon) + 0.008
                ):
                    continue
                d_proj, plat, plon = _point_to_seg_proj_km(lati, loni, alat, alon, blat, blon)
                if d_proj <= 0.015:
                    already_touching = True
                    break
                if d_proj < best_d:
                    best_d = d_proj
                    best_pt = (plat, plon)
            if already_touching:
                break
        if already_touching:
            continue
        if best_pt is not None:
            snap_pt = [round(best_pt[1], 5), round(best_pt[0], 5)]
            if ei == 0:
                kept_records[ki][2].insert(0, snap_pt)
            else:
                kept_records[ki][2].append(snap_pt)
            stats["tjuncs_snapped"] += 1

    keep_by_feat: dict[int, list[list[list[float]]]] = {}
    for fi, _layer, coords in kept_records:
        keep_by_feat.setdefault(fi, []).append(coords)

    # Rebuild feature list cleanly (preserving construction, interconnectors, subsea_ac)
    new_features: list[dict[str, Any]] = []
    for fi, feat in enumerate(features):
        props = feat.get("properties") or {}
        layer = props.get("layer")
        hvdc_kind = props.get("hvdc_kind")

        if hvdc_kind == "interconnector":
            # Snap GB landfall end (last vertex, oriented Remote -> GB) into landing hub
            geom = feat.get("geometry") or {}
            if geom.get("type") == "LineString" and len(geom["coordinates"]) >= 2:
                pts = [list(p) for p in geom["coordinates"]]
                end_pt = pts[-1]
                node, d = _nearest_node(end_pt[1], end_pt[0], tx_hubs, max_km=0.95, prefer_min_kv=275)
                if node and 0.015 < d <= 0.95:
                    pts.append([round(node["lon"], 5), round(node["lat"], 5)])
                    feat = {**feat, "geometry": {"type": "LineString", "coordinates": pts}}
                    stats["ic_landfalls_snapped"] += 1
            elif geom.get("type") == "MultiLineString" and geom.get("coordinates"):
                parts = [[list(p) for p in part] for part in geom["coordinates"]]
                best_ic: tuple[float, int, int, dict[str, Any]] | None = None
                for p_idx, part in enumerate(parts):
                    if len(part) < 2:
                        continue
                    for end_i in (0, -1):
                        pt = part[end_i]
                        node, d = _nearest_node(pt[1], pt[0], tx_hubs, max_km=0.95, prefer_min_kv=275)
                        if node and 0.015 < d <= 0.95 and (best_ic is None or d < best_ic[0]):
                            best_ic = (d, p_idx, end_i, node)
                if best_ic is not None:
                    _d, p_idx, end_i, node = best_ic
                    snap = [round(node["lon"], 5), round(node["lat"], 5)]
                    if end_i == 0:
                        parts[p_idx].insert(0, snap)
                    else:
                        parts[p_idx].append(snap)
                    feat = {**feat, "geometry": {"type": "MultiLineString", "coordinates": parts}}
                    stats["ic_landfalls_snapped"] += 1
            new_features.append(feat)
            continue

        if layer == "construction" or hvdc_kind == "subsea_ac":
            new_features.append(feat)
            continue

        kept_parts = keep_by_feat.get(fi, [])
        if not kept_parts:
            continue
        geom_out = (
            {"type": "LineString", "coordinates": kept_parts[0]}
            if len(kept_parts) == 1
            else {"type": "MultiLineString", "coordinates": kept_parts}
        )
        new_features.append({**feat, "geometry": geom_out})

    payload["features"] = new_features
    GRID_LINES_PATH.write_text(
        json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    return stats


def harmonize_132kv_lines(all_nodes: list[dict[str, Any]]) -> dict[str, int]:
    """Prune 132 kV yard scraps & snap dangling 132 kV endpoints into visible GSP/ETYS/BSP nodes."""
    payload = json.loads(SUBTX_132KV_PATH.read_text(encoding="utf-8"))
    features = payload.get("features", [])

    indexed_lines: list[list[list[float]]] = []
    line_refs: list[tuple[int, int]] = []
    for fi, feat in enumerate(features):
        geom = feat.get("geometry") or {}
        if geom.get("type") == "LineString":
            indexed_lines.append(geom["coordinates"])
            line_refs.append((fi, 0))
        elif geom.get("type") == "MultiLineString":
            for pi, part in enumerate(geom["coordinates"]):
                indexed_lines.append(part)
                line_refs.append((fi, pi))

    ep_grid = _build_endpoint_grid(indexed_lines)

    stats = {"dups_removed": 0, "scraps_pruned": 0, "endpoints_snapped": 0, "orphans_pruned": 0}
    seen_132_sigs: set[tuple[float, ...]] = set()
    kept_132: list[tuple[int, list[list[float]]]] = []

    surviving_132: list[tuple[int, list[list[float]]]] = []
    for li, (fi, _pi) in enumerate(line_refs):
        coords = [list(pt) for pt in indexed_lines[li]]
        if len(coords) < 2:
            continue
        sig = _polyline_dedup_sig(coords)
        if sig in seen_132_sigs:
            stats["dups_removed"] += 1
            continue
        seen_132_sigs.add(sig)
        seg_len = polyline_length_km(coords)
        s_lat, s_lon = coords[0][1], coords[0][0]
        e_lat, e_lon = coords[-1][1], coords[-1][0]
        s_dang = _is_dangling_endpoint(li, s_lat, s_lon, ep_grid)
        e_dang = _is_dangling_endpoint(li, e_lat, e_lon, ep_grid)

        s_node, s_dist = _nearest_node(s_lat, s_lon, all_nodes, max_km=0.65)
        e_node, e_dist = _nearest_node(e_lat, e_lon, all_nodes, max_km=0.65)

        # Prune isolated tiny busbar scraps inside a single substation compound
        if seg_len < 0.30 and s_node and e_node and s_node["id"] == e_node["id"]:
            stats["scraps_pruned"] += 1
            continue
        if seg_len < 0.22 and (s_dang and e_dang) and (s_node or e_node):
            stats["scraps_pruned"] += 1
            continue

        surviving_132.append((fi, coords))

    ep_grid_132_surv = _build_endpoint_grid([rec[1] for rec in surviving_132])
    for si, (fi, coords) in enumerate(surviving_132):
        s_lat, s_lon = coords[0][1], coords[0][0]
        e_lat, e_lon = coords[-1][1], coords[-1][0]
        s_dang = _is_dangling_endpoint(si, s_lat, s_lon, ep_grid_132_surv)
        e_dang = _is_dangling_endpoint(si, e_lat, e_lon, ep_grid_132_surv)
        s_node, s_dist = _nearest_node(s_lat, s_lon, all_nodes, max_km=0.65)
        e_node, e_dist = _nearest_node(e_lat, e_lon, all_nodes, max_km=0.65)

        if s_dang and s_node and 0.015 < s_dist <= 0.65:
            coords.insert(0, [round(s_node["lon"], 5), round(s_node["lat"], 5)])
            stats["endpoints_snapped"] += 1
        if e_dang and e_node and 0.015 < e_dist <= 0.65:
            coords.append([round(e_node["lon"], 5), round(e_node["lat"], 5)])
            stats["endpoints_snapped"] += 1

        kept_132.append((fi, coords))

    # Prune truly orphaned floating 132 kV fragments (< 6 km total AND > 2.5 km from any GSP/ETYS/BSP)
    n_k = len(kept_132)
    ep_b: dict[tuple[int, int], list[tuple[int, float, float]]] = {}
    for idx_k, (_fi, cl) in enumerate(kept_132):
        for pt in (cl[0], cl[-1]):
            cx, cy = int(math.floor(pt[0] / 0.003)), int(math.floor(pt[1] / 0.003))
            ep_b.setdefault((cx, cy), []).append((idx_k, float(pt[1]), float(pt[0])))
    adj_k: list[list[int]] = [[] for _ in range(n_k)]
    for idx_k, (_fi, cl) in enumerate(kept_132):
        for pt in (cl[0], cl[-1]):
            lat, lon = float(pt[1]), float(pt[0])
            cx, cy = int(math.floor(lon / 0.003)), int(math.floor(lat / 0.003))
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for oidx, olat, olon in ep_b.get((cx + dx, cy + dy), ()):
                        if oidx != idx_k and dist_km(lat, lon, olat, olon) <= 0.15:
                            adj_k[idx_k].append(oidx)

    drop_k: set[int] = set()
    vis_k = [False] * n_k
    for idx_k in range(n_k):
        if vis_k[idx_k]:
            continue
        comp: list[int] = []
        q = [idx_k]
        vis_k[idx_k] = True
        while q:
            u = q.pop()
            comp.append(u)
            for nb in adj_k[u]:
                if not vis_k[nb]:
                    vis_k[nb] = True
                    q.append(nb)
        tot_km = sum(polyline_length_km(kept_132[u][1]) for u in comp)
        if tot_km >= 6.0:
            continue
        near_any = False
        for u in comp:
            cl = kept_132[u][1]
            for pt in (cl[0], cl[-1]):
                node_hit, _d = _nearest_node(float(pt[1]), float(pt[0]), all_nodes, max_km=2.5)
                if node_hit is not None:
                    near_any = True
                    break
            if near_any:
                break
        if not near_any:
            for u in comp:
                drop_k.add(u)
            stats["orphans_pruned"] += len(comp)

    keep_by_feat: dict[int, list[list[list[float]]]] = {}
    for idx_k, (fi, coords) in enumerate(kept_132):
        if idx_k not in drop_k:
            keep_by_feat.setdefault(fi, []).append(coords)

    new_features: list[dict[str, Any]] = []
    for fi, feat in enumerate(features):
        kept_parts = keep_by_feat.get(fi, [])
        if not kept_parts:
            continue
        geom_out = (
            {"type": "LineString", "coordinates": kept_parts[0]}
            if len(kept_parts) == 1
            else {"type": "MultiLineString", "coordinates": kept_parts}
        )
        new_features.append({**feat, "geometry": geom_out})

    payload["features"] = new_features
    SUBTX_132KV_PATH.write_text(
        json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    return stats


def align_eponymous_station_coords(tx_hubs: list[dict[str, Any]]) -> dict[str, int]:
    """Correct coarse OSUKED postcode-centroid station coordinates when an onshore power station
    has an exact eponymous ETYS switchyard (e.g. Carrington, Coryton, Rye House, West Burton,
    Torness, Dinorwig, Staythorpe, Keadby, Saltend) within 35 km.

    Places the station symbol ~350 m from the switchyard so both remain cleanly visible
    connected by a short busbar lead-in instead of snapping to a wrong 132 kV BSP kilometres away.
    """
    if not STATIONS_PATH.exists() or not ETYS_SUBS_PATH.exists():
        return {"aligned": 0}

    st_payload = json.loads(STATIONS_PATH.read_text(encoding="utf-8"))
    stations = st_payload.get("stations") or {}
    etys_sites = json.loads(ETYS_SUBS_PATH.read_text(encoding="utf-8")).get("sites") or []

    by_stem: dict[str, list[dict[str, Any]]] = {}
    for s in etys_sites:
        for bid in s.get("bus_ids") or [s["id"]]:
            by_stem.setdefault(str(bid)[:4].upper(), []).append(s)

    offshore_kw = (
        "offshore", "dogger", "hornsea", "walney", "gwynt", "burbo", "triton",
        "moray", "beatrice", "seagreen", "east-anglia", "rampion", "london-array",
        "thanet", "galloper", "gabbard", "race-bank", "sheringham", "dudgeon",
        "westermost", "lincs", "humber", "duddon", "robin-rigg", "neart", "hywind",
        "kincardine-offshore",
    )
    stop_words = {
        "power", "station", "wind", "farm", "windfarm", "generator", "energy",
        "limited", "ltd", "north", "south", "east", "west", "central", "green",
        "park", "plant", "solar", "hydro", "cascade", "extension", "substation",
        "development", "centre", "point", "creek", "bridge", "field", "fields",
        "hill", "valley", "moor", "wood", "house", "head", "bay", "loch", "glen",
    }

    aligned = 0
    for st_id, st in sorted(stations.items()):
        low_id = st_id.lower()
        if any(k in low_id for k in offshore_kw):
            continue
        slat, slon = float(st["lat"]), float(st["lon"])
        st_name = str(st.get("name") or st_id)
        st_tokens = {
            w for w in re.split(r"[^a-z]+", st_name.lower())
            if len(w) >= 4 and w not in stop_words
        }
        bmus = list(st.get("bmus") or []) + list(st.get("ngc_bmus") or [])
        stems = {
            re.sub(r"^(?:[A-Z]_|2__|V__)", "", str(b).upper())[:4]
            for b in bmus
            if b
        }

        cands: list[dict[str, Any]] = []
        seen_c: set[str] = set()
        for sm in stems:
            for s in by_stem.get(sm, ()):
                if s["id"] not in seen_c:
                    seen_c.add(s["id"])
                    cands.append(s)
        # Also allow strong name-based eponymous matches (e.g. West Burton -> WBUR_1, Rye House -> RYEH_1)
        st_clean_full = re.sub(r"[^a-z0-9]", "", st_name.lower())
        if st_tokens or len(st_clean_full) >= 6:
            for s in etys_sites:
                if s["id"] in seen_c:
                    continue
                sn = str(s.get("name") or "").lower()
                sn_clean_full = re.sub(r"[^a-z0-9]", "", sn)
                s_tokens = {
                    w for w in re.split(r"[^a-z]+", sn)
                    if len(w) >= 4 and w not in stop_words
                }
                if (st_tokens & s_tokens) or (
                    len(st_clean_full) >= 6 and len(sn_clean_full) >= 6 and st_clean_full[:6] == sn_clean_full[:6]
                ):
                    seen_c.add(s["id"])
                    cands.append(s)

        best_site = None
        best_d = 35.0
        for s in cands:
            sn = str(s.get("name") or "").lower()
            # Require at least one shared name prefix/token (prevent accidental 4-char stem collisions)
            sn_clean = re.sub(r"[^a-z0-9]", "", sn)
            st_clean = re.sub(r"[^a-z0-9]", "", st_name.lower())
            name_match = (
                (len(sn_clean) >= 4 and sn_clean[:5] in st_clean)
                or (len(st_clean) >= 4 and st_clean[:5] in sn_clean)
                or any(tok in sn for tok in st_tokens)
            )
            if not name_match:
                continue
            d = dist_km(slat, slon, float(s["lat"]), float(s["lon"]))
            if 2.2 < d < best_d:
                best_d = d
                best_site = s

        if best_site is None:
            continue

        # Offset ~350 m toward the original bearing so station circle & substation hex sit cleanly side-by-side
        elat, elon = float(best_site["lat"]), float(best_site["lon"])
        cos_lat = max(0.35, math.cos(math.radians(elat)))
        dx = (slon - elon) * cos_lat
        dy = slat - elat
        ang = math.atan2(dy, dx) if (abs(dx) > 1e-6 or abs(dy) > 1e-6) else 0.78
        off_km = 0.38
        new_lat = elat + (off_km * math.sin(ang)) / 111.32
        new_lon = elon + (off_km * math.cos(ang)) / (111.32 * cos_lat)
        st["lat"] = round(new_lat, 5)
        st["lon"] = round(new_lon, 5)
        aligned += 1

    if aligned:
        STATIONS_PATH.write_text(
            json.dumps(st_payload, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
    return {"aligned": aligned}


def build_station_spurs(
    tx_hubs: list[dict[str, Any]],
    standalone_bsps: list[dict[str, Any]],
    all_nodes: list[dict[str, Any]],
) -> dict[str, Any]:
    """Generate grid-connection spurs linking every GB power station into its target substation."""
    stations = json.loads(STATIONS_PATH.read_text(encoding="utf-8")).get("stations", {})
    flow_model = (
        json.loads(FLOW_MODEL_PATH.read_text(encoding="utf-8"))
        if FLOW_MODEL_PATH.exists()
        else {}
    )
    buses: list[list[Any]] = flow_model.get("buses") or []
    bus_site_ids: list[str] = [str(b[4]) if len(b) >= 5 else "" for b in buses]
    station_bus: dict[str, int] = flow_model.get("station_bus") or {}

    # Map ETYS site_id -> visible tx_hub (GSP diamond if is_gsp else ETYS hex)
    hub_by_etys_site: dict[str, dict[str, Any]] = {}
    for h in tx_hubs:
        esid = h.get("etys_site_id")
        if esid and esid not in hub_by_etys_site:
            hub_by_etys_site[esid] = h

    # Index all physical OSM overhead lines so onshore stations never shoot long straight
    # spurs across closer 400/275/132 kV corridors (e.g. Harburnhead -> Drumcross across 400 kV!)
    osm_hv_segs: list[tuple[float, float, float, float, int]] = []
    osm_hv_grid: dict[tuple[int, int], list[int]] = {}
    HV_CELL = 0.05

    def _add_hv_coords(cl: list[list[float]], kv_val: int) -> None:
        for i in range(len(cl) - 1):
            alat, alon = float(cl[i][1]), float(cl[i][0])
            blat, blon = float(cl[i + 1][1]), float(cl[i + 1][0])
            sidx = len(osm_hv_segs)
            osm_hv_segs.append((alat, alon, blat, blon, kv_val))
            x0, x1 = int(math.floor(min(alon, blon) / HV_CELL)), int(math.floor(max(alon, blon) / HV_CELL))
            y0, y1 = int(math.floor(min(alat, blat) / HV_CELL)), int(math.floor(max(alat, blat) / HV_CELL))
            for gx in range(x0, x1 + 1):
                for gy in range(y0, y1 + 1):
                    osm_hv_grid.setdefault((gx, gy), []).append(sidx)

    if GRID_LINES_PATH.exists():
        g_pay = json.loads(GRID_LINES_PATH.read_text(encoding="utf-8"))
        for feat in g_pay.get("features") or []:
            p = feat.get("properties") or {}
            lay = str(p.get("layer") or "")
            if lay == "construction" or p.get("hvdc_kind") in ("interconnector", "subsea_ac"):
                continue
            kv_val = 400 if lay in ("400kv", "hvdc") else 275
            geom = feat.get("geometry") or {}
            cls = [geom["coordinates"]] if geom.get("type") == "LineString" else (geom.get("coordinates") or [])
            for cl in cls:
                _add_hv_coords(cl, kv_val)

    if SUBTX_132KV_PATH.exists():
        s_pay = json.loads(SUBTX_132KV_PATH.read_text(encoding="utf-8"))
        for feat in s_pay.get("features") or []:
            geom = feat.get("geometry") or {}
            cls = [geom["coordinates"]] if geom.get("type") == "LineString" else (geom.get("coordinates") or [])
            for cl in cls:
                _add_hv_coords(cl, 132)

    def _nearest_hv_line(
        lat: float,
        lon: float,
        max_km: float,
        max_kv: int = 400,
        min_kv: int = 0,
    ) -> tuple[float, float, float, int] | None:
        cx, cy = int(math.floor(lon / HV_CELL)), int(math.floor(lat / HV_CELL))
        span = max(1, int(math.ceil((max_km / 65.0) / HV_CELL)) + 1)
        best: tuple[float, float, float, int] | None = None
        seen_s: set[int] = set()
        for dx in range(-span, span + 1):
            for dy in range(-span, span + 1):
                for sidx in osm_hv_grid.get((cx + dx, cy + dy), ()):
                    if sidx in seen_s:
                        continue
                    seen_s.add(sidx)
                    alat, alon, blat, blon, skv = osm_hv_segs[sidx]
                    if skv > max_kv or skv < min_kv:
                        continue
                    d_p, plat, plon = _point_to_seg_proj_km(lat, lon, alat, alon, blat, blon)
                    if d_p <= max_km and (best is None or d_p < best[0]):
                        best = (d_p, plat, plon, skv)
        return best

    features: list[dict[str, Any]] = []
    counts = {"etys_exact": 0, "bsp_local": 0, "tx_nearest": 0, "line_tap": 0, "offshore_cable": 0}

    # Load simplified DNO land polygons (stdlib ray-casting) so offshore wind detection
    # distinguishes genuine marine wind farms from remote onshore Scottish Highland wind farms.
    land_rings: list[tuple[float, float, float, float, list[list[float]]]] = []
    if BOUNDARIES_PATH.exists():
        b_geo = json.loads(BOUNDARIES_PATH.read_text(encoding="utf-8"))
        for feat in b_geo.get("features") or []:
            if (feat.get("properties") or {}).get("kind") != "dno_region":
                continue
            g = feat.get("geometry") or {}
            polys = [g["coordinates"]] if g.get("type") == "Polygon" else (g.get("coordinates") if g.get("type") == "MultiPolygon" else [])
            for poly in polys:
                if poly and len(poly[0]) >= 4:
                    ext = poly[0]
                    xs = [p[0] for p in ext]
                    ys = [p[1] for p in ext]
                    land_rings.append((min(xs), max(xs), min(ys), max(ys), ext))

    def _point_in_gb_land(lon: float, lat: float) -> bool:
        for minx, maxx, miny, maxy, ring in land_rings:
            if lon < minx or lon > maxx or lat < miny or lat > maxy:
                continue
            inside = False
            j = len(ring) - 1
            for i in range(len(ring)):
                xi, yi = ring[i][0], ring[i][1]
                xj, yj = ring[j][0], ring[j][1]
                if ((yi > lat) != (yj > lat)) and (lon < (xj - xi) * (lat - yi) / ((yj - yi) or 1e-12) + xi):
                    inside = not inside
                j = i
            if inside:
                return True
        return False

    # Partition visible transmission hubs for voltage-sanity matching:
    # GSPs (all have 132/33 kV distribution bays) and <= 132 kV ETYS sites are valid sub-tx hubs.
    subtx_tx_hubs = [
        h for h in tx_hubs if h.get("kind") == "gsp" or int(h.get("kv") or 400) <= 132
    ]

    for st_id, st in sorted(stations.items()):
        slat, slon = float(st["lat"]), float(st["lon"])
        fuel = str(st.get("fuel") or "OTHER").upper()
        cap_mw = float(st.get("capacity_mw") or 0.0)
        st_name_low = f"{st_id} {st.get('name') or ''}".lower()

        # Detect genuine offshore wind farms BEFORE choosing connection hub/voltage tier
        is_marine_point = bool(land_rings) and not _point_in_gb_land(slon, slat)
        is_truly_offshore = bool(
            fuel == "WIND"
            and (
                is_marine_point
                or "offshore" in st_name_low
                or "dogger" in st_name_low
                or "hornsea" in st_name_low
                or "seagreen" in st_name_low
                or "triton" in st_name_low
                or "moray-east" in st_name_low
                or "moray-west" in st_name_low
                or "moray east" in st_name_low
                or "moray west" in st_name_low
                or "beatrice" in st_name_low
                or "sheringham" in st_name_low
                or "dudgeon" in st_name_low
                or "race-bank" in st_name_low
                or "westermost" in st_name_low
                or "east-anglia" in st_name_low
                or "walney" in st_name_low
                or "gwynt" in st_name_low
                or "burbo" in st_name_low
                or "london-array" in st_name_low
                or "thanet" in st_name_low
                or "rampion" in st_name_low
                or "galloper" in st_name_low
                or "greater-gabbard" in st_name_low
                or "neart" in st_name_low
                or "kincardine-offshore" in st_name_low
                or "hywind" in st_name_low
            )
        )
        is_small_onshore = (not is_truly_offshore) and (0.0 < cap_mw < 50.0)
        is_med_onshore = (not is_truly_offshore) and (50.0 <= cap_mw < 150.0)
        bmus_list = list(st.get("bmus") or [])
        is_tx_bmu = any(str(b).startswith("T_") for b in bmus_list)
        is_large_tx = (not is_truly_offshore) and cap_mw >= 300.0 and is_tx_bmu

        # Find nearest visible transmission hub (up to 220 km for far-offshore North Sea wind
        # farms like Dogger Bank A/B and Hornsea), nearest <= 132 kV/GSP hub, and nearest standalone BSP.
        near_tx, d_tx = _nearest_node(slat, slon, tx_hubs, max_km=220.0)
        near_subtx, d_subtx = _nearest_node(slat, slon, subtx_tx_hubs, max_km=45.0)
        near_bsp, d_bsp = _nearest_node(slat, slon, standalone_bsps, max_km=35.0)

        # Best distribution-accessible hub (standalone 132 kV BSP, 132 kV ETYS site, or GSP)
        best_dist_hub = None
        d_dist_hub = 999.0
        best_dist_method = "tx_nearest"
        if near_bsp is not None and (near_subtx is None or d_bsp <= d_subtx):
            best_dist_hub, d_dist_hub, best_dist_method = near_bsp, d_bsp, "bsp_local"
        elif near_subtx is not None:
            best_dist_hub, d_dist_hub, best_dist_method = near_subtx, d_subtx, "tx_nearest"

        # Check exact ETYS bus match from flow_model.json
        exact_hub = None
        d_exact = 999.0
        b_idx = station_bus.get(st_id)
        if b_idx is not None and 0 <= b_idx < len(bus_site_ids):
            cand = hub_by_etys_site.get(bus_site_ids[b_idx])
            if cand is not None:
                d_exact = dist_km(slat, slon, cand["lat"], cand["lon"])
                exact_hub = cand

        chosen = None
        chosen_d = 999.0
        method = "tx_nearest"

        # 0. For offshore wind farms & explicitly verified major transmission stations (>= 300 MW),
        #    ALWAYS honor the DC flow model's exact ETYS landfall hub (`exact_hub`) so visual cables,
        #    Spotlight, and the DC Power Flow solver agree 100% (e.g. Dogger Bank A/B -> Creyke Beck,
        #    Hornsea 1/2 -> Killingholme, Lincs -> Walpole, Hunterston -> HUNE4, Cruachan -> CRUA2).
        EXACT_HUB_LOCKED_IDS = {
            "dogger-bank-a",
            "dogger-bank-b",
            "hornsea",
            "hornsea-two",
            "lincs-offshore-wind-farm",
            "hunterston-generator",
            "crauchan",
            "viking-wind-farm",
        }
        if exact_hub is not None and (
            st_id in EXACT_HUB_LOCKED_IDS
            or (is_truly_offshore and d_exact <= 220.0)
        ):
            chosen, chosen_d, method = exact_hub, d_exact, "etys_exact"
        # 1. If a standalone 132 kV BSP sits right beside the station (< 1.6 km, e.g. Lynemouth
        #    420 MW -> Woodhorn 132 kV BSP at 0.91 km) and closer than any tx_hub, connect there
        #    (skip for huge transmission-connected T_* plants unless literally co-located < 1.2 km).
        elif near_bsp is not None and d_bsp <= (1.15 if is_large_tx else 1.6) and (near_tx is None or d_bsp + 0.3 < d_tx):
            chosen, chosen_d, method = near_bsp, d_bsp, "bsp_local"
        # 2. Voltage sanity for small onshore generators (< 50 MW): strongly prefer a 132 kV BSP,
        #    132 kV ETYS hub, or GSP over a pure 400/275 kV Supergrid switching substation
        #    (e.g. 4.7 MW Craig 2 should not jump 15 km into Gretna 400 kV!).
        elif is_small_onshore and best_dist_hub is not None and (
            near_tx is None
            or (near_tx.get("kind") == "etys" and int(near_tx.get("kv") or 400) >= 275 and d_dist_hub <= d_tx * 2.4)
            or d_dist_hub <= d_tx + 1.5
        ):
            chosen, chosen_d, method = best_dist_hub, d_dist_hub, best_dist_method
        # 3. If exact flow-model ETYS hub is nearby (<= 15 km onshore, matching build_etys.py)
        elif exact_hub is not None and d_exact <= 15.0:
            chosen, chosen_d, method = exact_hub, d_exact, "etys_exact"
        # 4. For large transmission-connected stations (>= 300 MW T_*), always prefer nearest TX hub!
        elif is_large_tx and near_tx is not None:
            chosen, chosen_d, method = near_tx, d_tx, "tx_nearest"
        # 5. For large thermal/nuclear/hydro/wind >= 150 MW, prefer nearest transmission hub if within 12 km
        elif cap_mw >= 150.0 and near_tx is not None and d_tx <= 12.0:
            chosen, chosen_d, method = near_tx, d_tx, "tx_nearest"
        # 6. Otherwise connect to whichever visible node (TX hub or standalone BSP) is closest
        else:
            if near_bsp is not None and (near_tx is None or d_bsp < d_tx):
                chosen, chosen_d, method = near_bsp, d_bsp, "bsp_local"
            elif near_tx is not None:
                chosen, chosen_d, method = near_tx, d_tx, "tx_nearest"

        if chosen is None:
            continue

        # Voltage-safe overhead line tap:
        #   - Small (< 50 MW): ONLY tap 132 kV circuits (up to 5.5 km), NEVER 400/275 kV corridors
        #   - Medium (50-150 MW): tap <= 275 kV circuits (up to 4.0 km), NEVER 400 kV direct tap
        #   - Large T_* (>= 300 MW): ONLY tap >= 275 kV corridors (NEVER tap 132 kV!)
        #   - Other >= 150 MW or legacy 0 MW: tap any HV corridor (up to 3.5 km)
        if is_small_onshore:
            tap_min_kv, tap_max_kv, tap_max_km = 0, 132, 5.5
        elif is_med_onshore:
            tap_min_kv, tap_max_kv, tap_max_km = 0, 275, 4.0
        elif is_large_tx:
            tap_min_kv, tap_max_kv, tap_max_km = 275, 400, 3.5
        else:
            tap_min_kv, tap_max_kv, tap_max_km = 0, 400, 3.5
        near_line = _nearest_hv_line(slat, slon, max_km=tap_max_km, max_kv=tap_max_kv, min_kv=tap_min_kv)

        # If onshore station's hub is > 3.2 km away AND a voltage-appropriate overhead line passes
        # much closer (< 0.55x hub distance), tee cleanly into that circuit instead of shooting
        # a long crow-flies spur to a distant substation!
        target_lon, target_lat = float(chosen["lon"]), float(chosen["lat"])
        target_name = chosen["name"]
        target_kind = chosen["kind"]
        target_kv = chosen.get("kv", 132)
        if not is_truly_offshore and chosen_d > 3.2 and near_line is not None:
            d_line, l_lat, l_lon, l_kv = near_line
            if d_line <= tap_max_km and d_line < chosen_d * 0.55:
                target_lat, target_lon = l_lat, l_lon
                chosen_d = d_line
                target_name = f"{l_kv} kV Corridor (→ {chosen['name']})"
                target_kind = "line_tap"
                target_kv = l_kv
                method = "line_tap"

        # Skip visually zero-length spurs (< 40 m) where dot already sits directly atop the hub
        if chosen_d < 0.04:
            continue

        is_offshore = 1 if is_truly_offshore else 0
        if is_offshore:
            counts["offshore_cable"] += 1
        else:
            counts[method] += 1

        features.append(
            {
                "type": "Feature",
                "geometry": {
                    "type": "LineString",
                    "coordinates": [
                        [round(slon, 5), round(slat, 5)],
                        [round(target_lon, 5), round(target_lat, 5)],
                    ],
                },
                "properties": {
                    "kind": "station_spur",
                    "station_id": st_id,
                    "station_name": st.get("name") or st_id,
                    "fuel": fuel,
                    "target_id": str(chosen["id"]),
                    "target_name": target_name,
                    "target_kind": target_kind,
                    "target_kv": target_kv,
                    "dist_km": round(chosen_d, 2),
                    "is_offshore": is_offshore,
                },
            }
        )

    payload = {
        "type": "FeatureCollection",
        "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stats": {"spur_count": len(features), **counts},
        "features": features,
    }
    STATION_SPURS_OUT.write_text(
        json.dumps(payload, separators=(",", ":"), ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    return payload["stats"]


def _pt_to_seg_km(lat: float, lon: float, a: list[float], b: list[float]) -> tuple[float, list[float]]:
    cos_lat = max(0.35, math.cos(math.radians(lat)))
    px, py = lon * 111.32 * cos_lat, lat * 111.32
    ax, ay = a[0] * 111.32 * cos_lat, a[1] * 111.32
    bx, by = b[0] * 111.32 * cos_lat, b[1] * 111.32
    dx, dy = bx - ax, by - ay
    denom = dx * dx + dy * dy
    if denom < 1e-12:
        return math.hypot(px - ax, py - ay), [a[0], a[1]]
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / denom))
    cx, cy = ax + t * dx, ay + t * dy
    return math.hypot(px - cx, py - cy), [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]


def _extract_osm_anchors(
    features: list[dict[str, Any]], allowed_layers: set[str] | None = None
) -> tuple[list[tuple[float, float]], list[tuple[float, float]], list[tuple[list[float], list[float]]]]:
    """Extract true physical OSM junctions (deg>=3), sharp corners/terminals, and segments."""
    vert_deg: dict[tuple[float, float], int] = {}
    corners: list[tuple[float, float]] = []
    segs: list[tuple[list[float], list[float]]] = []

    for f in features:
        props = f.get("properties") or {}
        if allowed_layers is not None and props.get("layer") not in allowed_layers:
            continue
        if props.get("hvdc_kind") in ("interconnector", "subsea_ac"):
            continue
        geom = f.get("geometry") or {}
        parts = [geom["coordinates"]] if geom.get("type") == "LineString" else (geom.get("coordinates") or [])
        for ls in parts:
            if len(ls) < 2:
                continue
            for i in range(len(ls) - 1):
                segs.append((ls[i], ls[i + 1]))
            # Track vertex degree & endpoints/sharp corners
            for i, pt in enumerate(ls):
                key = (round(float(pt[0]), 4), round(float(pt[1]), 4))
                deg_add = 1 if (i == 0 or i == len(ls) - 1) else 2
                vert_deg[key] = vert_deg.get(key, 0) + deg_add
                if i == 0 or i == len(ls) - 1:
                    corners.append((float(pt[1]), float(pt[0])))
                else:
                    # Detect sharp bends (> 38 deg) such as underground cable loop turnarounds
                    v1x, v1y = ls[i][0] - ls[i - 1][0], ls[i][1] - ls[i - 1][1]
                    v2x, v2y = ls[i + 1][0] - ls[i][0], ls[i + 1][1] - ls[i][1]
                    n1, n2 = math.hypot(v1x, v1y), math.hypot(v2x, v2y)
                    if n1 > 1e-6 and n2 > 1e-6:
                        cos_a = max(-1.0, min(1.0, (v1x * v2x + v1y * v2y) / (n1 * n2)))
                        if math.degrees(math.acos(cos_a)) >= 38.0:
                            corners.append((float(pt[1]), float(pt[0])))

    junctions = [(lat, lon) for (lon, lat), deg in vert_deg.items() if deg >= 3]
    return junctions, corners, segs


def align_nodes_to_physical_osm() -> dict[str, int]:
    """Snap village-geocoded or rounded ETYS/GSP nodes onto physical OSM junctions and lines.

    Treats OpenStreetMap line geometry as physical ground truth and ETYS as electrical
    connectivity ground truth, saving all alignments to `data/etys/osm_aligned_coords.json`
    so `build_etys.py` preserves them deterministically.
    """
    grid_feats = json.loads(GRID_LINES_PATH.read_text(encoding="utf-8")).get("features", [])
    subtx_feats = json.loads(SUBTX_132KV_PATH.read_text(encoding="utf-8")).get("features", [])
    etys_payload = json.loads(ETYS_SUBS_PATH.read_text(encoding="utf-8"))
    gsps_payload = json.loads(GSPS_PATH.read_text(encoding="utf-8"))
    overrides = (
        json.loads(OVERRIDES_PATH.read_text(encoding="utf-8")).get("overrides", {})
        if OVERRIDES_PATH.exists()
        else {}
    )

    junc_400, corn_400, segs_400 = _extract_osm_anchors(grid_feats, {"400kv"})
    junc_tx, corn_tx, segs_tx = _extract_osm_anchors(grid_feats, {"400kv", "275kv", "hvdc"})
    junc_132, corn_132, segs_132 = _extract_osm_anchors(subtx_feats, None)

    sites: list[dict[str, Any]] = etys_payload.get("sites") or []
    gsps: list[dict[str, Any]] = gsps_payload.get("gsps") or []
    gsp_by_id = {g["id"]: g for g in gsps}

    def nearest_seg_pt(lat: float, lon: float, segs: list[tuple[list[float], list[float]]], max_km: float):
        best_d = max_km
        best_pt = None
        lat_tol = max_km / 80.0
        lon_tol = max_km / 45.0
        for a, b in segs:
            if lat < min(a[1], b[1]) - lat_tol or lat > max(a[1], b[1]) + lat_tol:
                continue
            if lon < min(a[0], b[0]) - lon_tol or lon > max(a[0], b[0]) + lon_tol:
                continue
            d, pt = _pt_to_seg_km(lat, lon, a, b)
            if d < best_d:
                best_d, best_pt = d, pt
        return best_d, best_pt

    def nearest_anchor(lat: float, lon: float, anchors: list[tuple[float, float]], max_km: float):
        best_d = max_km
        best_pt = None
        for alat, alon in anchors:
            if abs(lat - alat) > max_km / 80.0 or abs(lon - alon) > max_km / 45.0:
                continue
            d = dist_km(lat, lon, alat, alon)
            if d < best_d:
                best_d, best_pt = d, (alat, alon)
        return best_d, best_pt

    # Keep track of all site positions to prevent collapsing two distinct substations onto 1 spot
    all_site_coords = [(s["id"], float(s["lat"]), float(s["lon"])) for s in sites]
    claimed_junctions: set[tuple[int, int]] = set()
    aligned_map: dict[str, dict[str, Any]] = (
        json.loads(OSM_ALIGNED_OUT.read_text(encoding="utf-8")).get("aligned", {})
        if OSM_ALIGNED_OUT.exists()
        else {}
    )
    stats = {"junction_snaps": 0, "corner_snaps": 0, "line_snaps": 0, "already_aligned": 0}

    def collides(site_id: str, nlat: float, nlon: float, min_sep_km: float = 0.28) -> bool:
        for oid, olat, olon in all_site_coords:
            if oid == site_id:
                continue
            if abs(nlat - olat) < 0.005 and abs(nlon - olon) < 0.008:
                if dist_km(nlat, nlon, olat, olon) < min_sep_km:
                    return True
        return False

    for idx_s, s in enumerate(sites):
        sid = s["id"]
        bus_ids = list(s.get("bus_ids") or [sid])
        gsp_ids = list(s.get("gsp_ids") or [])
        if any(bid in overrides for bid in bus_ids) or sid in overrides:
            continue

        lat, lon = float(s["lat"]), float(s["lon"])
        max_kv = int(s.get("max_kv") or 132)
        pref_juncs = junc_400 if max_kv >= 400 else (junc_tx if max_kv >= 275 else junc_132)
        pref_corns = corn_400 if max_kv >= 400 else (corn_tx if max_kv >= 275 else corn_132)
        pref_segs = segs_400 if max_kv >= 400 else (segs_tx if max_kv >= 275 else segs_132)

        # Check current distance to ANY matching physical OSM line (including 275/132 fallback)
        d_pref, pt_pref = nearest_seg_pt(lat, lon, pref_segs, max_km=1.6)
        d_tx, pt_tx = (d_pref, pt_pref) if max_kv < 400 else nearest_seg_pt(lat, lon, segs_tx, max_km=1.6)
        d_132, pt_132 = nearest_seg_pt(lat, lon, segs_132, max_km=1.2)
        best_curr = min(d_pref, d_tx if max_kv >= 275 else 999.0, d_132 if max_kv < 275 else 999.0)
        if best_curr <= 0.025:
            stats["already_aligned"] += 1
            continue

        new_lat, new_lon, method = None, None, None

        # Priority 1: Physical OSM T-junction / 4-way junction (deg >= 3) within 1.8 km
        # (e.g., Hambleton village -> Hambleton Moss Side 400 kV 4-way junction!)
        dj, jpt = nearest_anchor(lat, lon, pref_juncs, max_km=1.8)
        if jpt is None and max_kv >= 400:
            dj, jpt = nearest_anchor(lat, lon, junc_tx, max_km=1.5)
        if jpt is not None:
            jkey = (int(round(jpt[0] * 1000)), int(round(jpt[1] * 1000)))
            if jkey not in claimed_junctions and not collides(sid, jpt[0], jpt[1]):
                # Verify no other ETYS site is closer to this junction
                closer_other = any(
                    oid != sid and dist_km(olat, olon, jpt[0], jpt[1]) < dj - 0.05
                    for oid, olat, olon in all_site_coords
                )
                if not closer_other:
                    new_lat, new_lon, method = jpt[0], jpt[1], "osm_junction"
                    claimed_junctions.add(jkey)

        # Priority 2: Sharp corner / cable-loop terminal vertex within 0.55 km
        # (e.g., West George Street 275 kV Glasgow cable turnaround!)
        if new_lat is None:
            dc, cpt = nearest_anchor(lat, lon, pref_corns, max_km=0.55)
            if cpt is None and max_kv >= 275:
                dc, cpt = nearest_anchor(lat, lon, corn_tx, max_km=0.55)
            if cpt is None:
                dc, cpt = nearest_anchor(lat, lon, corn_132, max_km=0.45)
            if cpt is not None and not collides(sid, cpt[0], cpt[1]):
                new_lat, new_lon, method = cpt[0], cpt[1], "osm_corner"

        # Priority 3: Nearest projected point on physical OSM line (1.4 km TX, 1.0 km 132 kV)
        if new_lat is None:
            cand_pt = None
            if pt_pref is not None and d_pref <= 1.4:
                cand_pt = (pt_pref[1], pt_pref[0])
            elif pt_tx is not None and d_tx <= 1.4:
                cand_pt = (pt_tx[1], pt_tx[0])
            elif pt_132 is not None and d_132 <= 1.0:
                cand_pt = (pt_132[1], pt_132[0])
            if cand_pt is not None and not collides(sid, cand_pt[0], cand_pt[1]):
                new_lat, new_lon, method = cand_pt[0], cand_pt[1], "osm_line"

        if new_lat is not None and new_lon is not None:
            shift_km = round(dist_km(lat, lon, new_lat, new_lon), 3)
            if shift_km > 0.015:
                if method == "osm_junction":
                    stats["junction_snaps"] += 1
                elif method == "osm_corner":
                    stats["corner_snaps"] += 1
                elif method == "osm_line":
                    stats["line_snaps"] += 1
                nlat_r, nlon_r = round(new_lat, 6), round(new_lon, 6)
                s["lat"] = nlat_r
                s["lon"] = nlon_r
                all_site_coords[idx_s] = (sid, nlat_r, nlon_r)
                for gid in gsp_ids:
                    if gid in gsp_by_id:
                        gsp_by_id[gid]["lat"] = nlat_r
                        gsp_by_id[gid]["lon"] = nlon_r
                rec = {
                    "lat": nlat_r,
                    "lon": nlon_r,
                    "old_lat": round(lat, 6),
                    "old_lon": round(lon, 6),
                    "shift_km": shift_km,
                    "method": method,
                }
                for key_id in set(bus_ids + gsp_ids + [sid]):
                    aligned_map[key_id] = rec

    # Unify twin-offset GSP/ETYS pairs sharing the same name or 4-char stem within 1.8 km
    # (e.g. KILB Parkhall vs KILB1 Clydebank, GRMO vs GRMO2, UPPB_1/UPPB_3, LALE, HARK_1)
    stats["twin_unifications"] = 0
    all_osm_segs = segs_tx + segs_132

    def _clean_sub_name(val: str) -> str:
        s_low = str(val or "").lower()
        for tok in ("boundary node", "substation", "gsp", "tee", "grid", "bsp", "275kv", "400kv", "132kv"):
            s_low = s_low.replace(tok, " ")
        return "".join(ch for ch in s_low if ch.isalnum())

    for g in gsps_payload.get("gsps", []):
        gid = str(g["id"])
        if gid in overrides:
            continue
        glat, glon = float(g["lat"]), float(g["lon"])
        gname = _clean_sub_name(g.get("name", ""))
        gstem = gid[:4].upper()
        best_s = None
        best_d = 1.8
        for s in sites:
            s_bus_ids = list(s.get("bus_ids") or [s["id"]])
            if s["id"] in overrides or any(bid in overrides for bid in s_bus_ids):
                continue
            slat, slon = float(s["lat"]), float(s["lon"])
            d = dist_km(glat, glon, slat, slon)
            if 0.025 < d < best_d:
                sname = _clean_sub_name(s.get("name", ""))
                sstem = str(s["id"])[:4].upper()
                if (gname and gname == sname) or (gstem == sstem):
                    best_d = d
                    best_s = s
        if best_s is not None:
            slat, slon = float(best_s["lat"]), float(best_s["lon"])
            dg_osm, _ = nearest_seg_pt(glat, glon, all_osm_segs, max_km=1.5)
            ds_osm, _ = nearest_seg_pt(slat, slon, all_osm_segs, max_km=1.5)
            # Pick whichever coordinate is closer to the actual OSM power lines!
            if dg_osm <= ds_osm:
                ul_lat, ul_lon = round(glat, 6), round(glon, 6)
                moved_old = (round(slat, 6), round(slon, 6))
            else:
                ul_lat, ul_lon = round(slat, 6), round(slon, 6)
                moved_old = (round(glat, 6), round(glon, 6))
            g["lat"], g["lon"] = ul_lat, ul_lon
            best_s["lat"], best_s["lon"] = ul_lat, ul_lon
            if not g.get("etys_site_id"):
                g["etys_site_id"] = best_s["id"]
            if gid not in (best_s.get("gsp_ids") or []):
                best_s.setdefault("gsp_ids", []).append(gid)
                best_s["is_gsp"] = True
            rec = {
                "lat": ul_lat,
                "lon": ul_lon,
                "old_lat": moved_old[0],
                "old_lon": moved_old[1],
                "shift_km": round(best_d, 3),
                "method": "twin_gsp_etys_unify",
            }
            for key_id in set(list(best_s.get("bus_ids") or []) + list(best_s.get("gsp_ids") or []) + [best_s["id"], gid]):
                aligned_map[key_id] = rec
            stats["twin_unifications"] += 1

    ETYS_SUBS_PATH.write_text(
        json.dumps(etys_payload, separators=(",", ":"), ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    GSPS_PATH.write_text(
        json.dumps(gsps_payload, separators=(",", ":"), ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    OSM_ALIGNED_OUT.write_text(
        json.dumps(
            {
                "generated_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "description": "Physical OpenStreetMap junction/line coordinate alignments for offset ETYS/GSP nodes",
                "count": len(aligned_map),
                "aligned": dict(sorted(aligned_map.items())),
            },
            indent=2,
            ensure_ascii=False,
        )
        + "\n",
        encoding="utf-8",
    )
    return stats


def main() -> None:
    align_stats = align_nodes_to_physical_osm()
    print(f"Aligned ETYS/GSP nodes to physical OSM geometry: {align_stats}")

    tx_hubs, standalone_bsps, all_nodes = load_visible_nodes()
    print(
        f"Loaded visible GB nodes: {len(tx_hubs)} transmission hubs (GSP + non-GSP ETYS), "
        f"{len(standalone_bsps)} standalone 132 kV BSPs"
    )

    grid_stats = harmonize_grid_lines(tx_hubs)
    print(f"Harmonized grid_lines.geojson: {grid_stats}")

    subtx_stats = harmonize_132kv_lines(all_nodes)
    print(f"Harmonized subtransmission_132kv.geojson: {subtx_stats}")

    st_align_stats = align_eponymous_station_coords(tx_hubs)
    print(f"Aligned drifted onshore power stations to eponymous ETYS switchyards: {st_align_stats}")

    spur_stats = build_station_spurs(tx_hubs, standalone_bsps, all_nodes)
    print(f"Built station_spurs.geojson ({STATION_SPURS_OUT.stat().st_size / 1024:.1f} KB): {spur_stats}")


if __name__ == "__main__":
    main()
