#!/usr/bin/env python3
"""Offline pre-bake builder for the 688-bus, 1,128-circuit GB ETYS transmission model.

Reads manually verified substation coordinates and ETYS FLOP connectivity from `data/etys/`
(extracted from MASCOPF), reconciles coordinates against `site/static/gsps.json`, and builds:
  1. Audited & FLOP-enriched `site/static/gsps.json`
  2. Clickable physical transmission substation registry `site/static/etys_substations.json`
  3. True 688-bus / 1,128-circuit DC power flow graph `site/static/flow_model.json`
     with vertex-perfect projection onto `site/static/grid_lines.geojson`.

Pure Python 3.12+ standard library so it can run offline in any environment.
"""

from __future__ import annotations

import collections
import csv
import heapq
import json
import math
import re
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parent.parent
ETYS_DIR = REPO_ROOT / "data" / "etys"
STATIC_DIR = REPO_ROOT / "site" / "static"

COORDS_CSV = ETYS_DIR / "coordinates.csv"
FES_GSP_CSV = ETYS_DIR / "fes2022_regional_breakdown_gsp_info.csv"
GROUP_CONN_JSON = ETYS_DIR / "group_connections.json"
WITHIN_CONN_JSON = ETYS_DIR / "within_group_connections.json"
OVERRIDES_JSON = ETYS_DIR / "coord_overrides.json"
OSM_ALIGNED_JSON = ETYS_DIR / "osm_aligned_coords.json"

GSPS_PATH = STATIC_DIR / "gsps.json"
STATIONS_PATH = STATIC_DIR / "stations.json"
GRID_LINES_PATH = STATIC_DIR / "grid_lines.geojson"
SUBTX_132KV_PATH = STATIC_DIR / "subtransmission_132kv.geojson"
PRIMARY_SUBS_PATH = STATIC_DIR / "primary_substations.json"
SUBTX_INFERRED_OUT = STATIC_DIR / "subtx_inferred.geojson"
ETYS_SUBS_OUT = STATIC_DIR / "etys_substations.json"
FLOW_MODEL_OUT = STATIC_DIR / "flow_model.json"

# Exact ETYS bus IDs for GB interconnectors (preferred over geographic fallback)
IC_EXACT_BUS: dict[str, list[str]] = {
    "INTFR": ["SELL_1"],
    "INTIFA2": ["CHIL", "LOVE_1"],
    "INTELEC": ["SELL_1"],
    "INTNED": ["GRAI"],
    "INTNEM": ["RICH_J"],
    "INTNSL": ["BLYT4", "BLYT2"],
    "INTVKL": ["BICF_1"],
    "INTIRL": ["AUCH2-"],
    "INTEW": ["CONQA1", "FLIB4"],
    "INTGRNL": ["PEMB_1"],
}

# Domestic GB HVDC bootstraps (not listed as AC overhead circuits in ETYS JSON)
DOMESTIC_HVDC_LINKS: list[dict[str, Any]] = [
    {
        "u_candidates": ["HUER4-", "HUER"],
        "v_candidates": ["CONQA1", "FLIB4", "CAPE4"],
        "name": "Western Link HVDC (Hunterston – Flintshire Bridge)",
        "kv": 600,
        "cap_mw": 2200,
        "b_val": 0.45,
        "pattern": re.compile(r"western\s*link", re.IGNORECASE),
    },
    {
        "u_candidates": ["SPIT2", "SPIT1"],
        "v_candidates": ["BLHI4", "BLHI2"],
        "name": "Caithness–Moray HVDC (Spittal – Blackhillock)",
        "kv": 320,
        "cap_mw": 1200,
        "b_val": 0.35,
        "pattern": re.compile(r"caithness|moray|spittal|blackhillock", re.IGNORECASE),
    },
    {
        "u_candidates": ["KERG_HVDC"],
        "v_candidates": ["SPIT2", "SPIT1"],
        "name": "Shetland HVDC Link (Kergord – Noss Head)",
        "kv": 320,
        "cap_mw": 600,
        "b_val": 0.28,
        "pattern": re.compile(r"shetland|kergord|noss\s*head", re.IGNORECASE),
    },
]

# Relative susceptance weighting (proportional to V^2 / X_0 per km)
KV_SUSCEPTANCE_FACTOR: dict[int, float] = {
    600: 1.50,
    500: 1.40,
    400: 1.00,
    320: 1.00,
    275: 0.47,
    132: 0.15,
    66: 0.06,
    33: 0.03,
}

# Approximate continuous thermal rating (MW) per circuit by voltage class
KV_THERMAL_CAP_MW: dict[int, int] = {
    400: 1800,
    275: 750,
    132: 160,
    66: 80,
    33: 45,
}


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def infer_bus_voltage_kv(bus_id: str, name: str = "") -> int:
    """Infer nominal busbar voltage (kV) from ETYS naming conventions."""
    bid = bus_id.strip().upper()
    nm = name.strip().upper()

    if "400KV" in nm or "400 KV" in nm:
        return 400
    if "275KV" in nm or "275 KV" in nm:
        return 275
    if "132KV" in nm or "132 KV" in nm:
        return 132
    if "66KV" in nm or "66 KV" in nm:
        return 66
    if "33KV" in nm or "33 KV" in nm:
        return 33
    if "22KV" in nm or "22 KV" in nm:
        return 22

    # Strip trailing dash used on some Scottish ETYS codes (e.g. HUER4-, AUCH2-, KINC2-)
    clean = bid.rstrip("-")
    if clean.endswith("_6"):
        return 66
    if clean.endswith("_3"):
        return 33
    if clean.endswith("_P"):
        return 132
    if clean.endswith("132"):
        return 132
    if re.search(r"4$", clean):
        return 400
    if re.search(r"2$", clean):
        return 275
    if re.search(r"1$", clean) or clean.endswith("_1"):
        return 132
    if re.search(r"3$", clean):
        return 275  # e.g. ROTI3, DALM3
    # Un-suffixed 4-letter English/Welsh supergrid nodes (e.g. HINP, GRAI, CHIL, SHUR)
    if len(clean) == 4 and clean.isalpha():
        return 400
    return 132


def clean_substation_name(raw_name: str, fallback_id: str) -> str:
    """Convert ALL-CAPS ETYS labels into readable Title Case while preserving acronyms."""
    text = (raw_name or "").strip()
    if not text:
        return fallback_id
    # If already mixed-case (e.g. from FES), keep cleanly trimmed
    if any(ch.islower() for ch in text):
        return re.sub(r"\s+", " ", text)

    acronyms = {
        "KV",
        "HVDC",
        "GIS",
        "LPN",
        "SPN",
        "ENW",
        "SPEN",
        "SSEN",
        "NPG",
        "NGED",
        "UKPN",
        "ICI",
        "CHP",
        "CCGT",
        "BESS",
        "GSP",
        "BSP",
        "II",
        "III",
        "IV",
        "A",
        "B",
        "C",
        "D",
        "E",
        "H",
        "J",
        "K",
        "L",
        "M",
        "N",
        "P",
    }
    words = []
    for tok in re.split(r"(\s+|[-/()])", text):
        if not tok or re.fullmatch(r"\s+|[-/()]", tok):
            words.append(tok)
            continue
        up = tok.upper()
        if up in acronyms or re.fullmatch(r"\d+KV", up):
            words.append(up.replace("KV", "kV"))
        else:
            words.append(tok.capitalize())
    return re.sub(r"\s+", " ", "".join(words)).strip()


def site_stem(bus_id: str) -> str:
    """Extract canonical 4-character ETYS substation site stem."""
    bid = bus_id.strip().upper()
    if bid.startswith("G_EXTRA"):
        return bid
    # Strip trailing voltage/bus markers
    m = re.match(r"^([A-Z]{4})", bid)
    return m.group(1) if m else bid


def point_to_segment_dist_deg(
    px: float, py: float, ax: float, ay: float, bx: float, by: float
) -> float:
    """Approximate Euclidean distance (scaled for GB latitude) from P to segment AB."""
    sx = 0.62
    dx = (bx - ax) * sx
    dy = by - ay
    seg_sq = dx * dx + dy * dy
    if seg_sq < 1e-12:
        return math.hypot((px - ax) * sx, py - ay)
    t = ((px - ax) * sx * dx + (py - ay) * dy) / seg_sq
    t = max(0.0, min(1.0, t))
    proj_x = ax + t * (bx - ax)
    proj_y = ay + t * (by - ay)
    return math.hypot((px - proj_x) * sx, py - proj_y)


def _read_text_flexible(path: Path) -> str:
    raw = path.read_bytes()
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def _build_underground_cone_polygon(
    gsp_lon: float,
    gsp_lat: float,
    bsp_lon: float,
    bsp_lat: float,
    half_angle_deg: float = 7.5,
    max_half_width_km: float = 0.85,
) -> list[list[float]]:
    """Build a sleek tapered translucent cone polygon from parent GSP to an unwired urban BSP."""
    cos_lat = max(0.35, math.cos(math.radians((gsp_lat + bsp_lat) * 0.5)))
    dx_km = (bsp_lon - gsp_lon) * 111.32 * cos_lat
    dy_km = (bsp_lat - gsp_lat) * 111.32
    dist_km = math.hypot(dx_km, dy_km)
    if dist_km < 0.15:
        return []

    base_angle = math.atan2(dy_km, dx_km)
    max_angle = math.atan2(max_half_width_km, dist_km)
    spread = min(math.radians(half_angle_deg), max_angle)

    # Smooth 5-point arc at the destination end around the BSP
    ring: list[list[float]] = [[round(gsp_lon, 5), round(gsp_lat, 5)]]
    steps = 5
    for k in range(steps + 1):
        ang = base_angle - spread + (2.0 * spread * k / steps)
        # Slightly flare radius along arc so centre reaches exact BSP
        px = gsp_lon + (dist_km * math.cos(ang)) / (111.32 * cos_lat)
        py = gsp_lat + (dist_km * math.sin(ang)) / 111.32
        ring.append([round(px, 5), round(py, 5)])
    ring.append([round(gsp_lon, 5), round(gsp_lat, 5)])
    return ring


def _polyline_length_km(coords: list[list[float]]) -> float:
    total = 0.0
    for i in range(1, len(coords)):
        total += haversine_km(
            coords[i - 1][1], coords[i - 1][0], coords[i][1], coords[i][0]
        )
    return total


def _endpoint_outward_unit(
    coords: list[list[float]], at_start: bool
) -> tuple[float, float] | None:
    """Return unit vector (dx_km, dy_km) pointing outward beyond a polyline endpoint."""
    if len(coords) < 2:
        return None
    if at_start:
        p_tip = coords[0]
        # Walk inward until at least ~0.25 km away to smooth tiny vertex jitters
        p_in = coords[1]
        for pt in coords[1:]:
            p_in = pt
            if haversine_km(p_tip[1], p_tip[0], pt[1], pt[0]) >= 0.25:
                break
    else:
        p_tip = coords[-1]
        p_in = coords[-2]
        for pt in reversed(coords[:-1]):
            p_in = pt
            if haversine_km(p_tip[1], p_tip[0], pt[1], pt[0]) >= 0.25:
                break

    cos_lat = max(0.35, math.cos(math.radians(p_tip[1])))
    dx = (p_tip[0] - p_in[0]) * 111.32 * cos_lat
    dy = (p_tip[1] - p_in[1]) * 111.32
    norm = math.hypot(dx, dy)
    if norm < 1e-6:
        return None
    return (dx / norm, dy / norm)


# Major GB estuary / strait barrier polylines — prevent inferred distribution cones & links crossing open water
GB_ESTUARY_BARRIERS: list[list[tuple[float, float]]] = [
    # Firth of Clyde (Clydebank/Renfrew -> Erskine Bridge -> Bowling, Dumbarton, Greenock, Gourock)
    [
        (-4.38, 55.885),
        (-4.42, 55.895),
        (-4.46, 55.92),
        (-4.56, 55.935),
        (-4.68, 55.965),
        (-4.86, 55.975),
        (-4.95, 55.91),
    ],
    # Firth of Forth (Kincardine -> Forth Bridges -> Inchkeith -> outer Firth)
    [(-3.72, 56.07), (-3.40, 56.00), (-3.15, 56.04), (-2.75, 56.13)],
    # Severn Estuary (Severn Crossing -> Avonmouth -> Cardiff -> Weston -> Barry)
    [(-2.62, 51.62), (-2.76, 51.51), (-3.02, 51.40), (-3.35, 51.31)],
    # Humber Estuary (Humber Bridge -> Hull -> Immingham -> Spurn)
    [(-0.45, 53.71), (-0.25, 53.72), (-0.08, 53.64), (0.14, 53.56)],
    # Mersey Estuary (Runcorn -> Garston -> Liverpool/Birkenhead -> mouth)
    [(-2.74, 53.35), (-2.91, 53.34), (-3.01, 53.40), (-3.05, 53.46)],
    # The Solent (Hurst Point -> Cowes -> Spithead)
    [(-1.56, 50.71), (-1.31, 50.77), (-1.05, 50.75)],
    # Thames Estuary (Dartford -> Tilbury -> Canvey -> Southend/Sheerness)
    [(0.25, 51.47), (0.42, 51.45), (0.62, 51.50), (0.85, 51.49)],
    # Firth of Tay (Tay Bridge -> Tayport -> mouth)
    [(-3.02, 56.45), (-2.88, 56.46), (-2.74, 56.45)],
    # Menai Strait
    [(-4.34, 53.14), (-4.16, 53.22), (-4.08, 53.28)],
    # Moray / Beauly / Cromarty / Dornoch Firths
    [(-4.26, 57.50), (-4.05, 57.58), (-3.80, 57.62)],
    [(-4.30, 57.66), (-4.00, 57.70)],
    [(-4.22, 57.86), (-3.98, 57.85)],
]


def _seg_intersects(
    ax: float,
    ay: float,
    bx: float,
    by: float,
    cx: float,
    cy: float,
    dx: float,
    dy: float,
) -> bool:
    def ccw(
        p1x: float, p1y: float, p2x: float, p2y: float, p3x: float, p3y: float
    ) -> bool:
        return (p3y - p1y) * (p2x - p1x) > (p2y - p1y) * (p3x - p1x)

    return ccw(ax, ay, cx, cy, dx, dy) != ccw(bx, by, cx, cy, dx, dy) and ccw(
        ax, ay, bx, by, cx, cy
    ) != ccw(ax, ay, bx, by, dx, dy)


def crosses_major_estuary(lon1: float, lat1: float, lon2: float, lat2: float) -> bool:
    for poly in GB_ESTUARY_BARRIERS:
        for i in range(len(poly) - 1):
            cx, cy = poly[i]
            dx, dy = poly[i + 1]
            if _seg_intersects(lon1, lat1, lon2, lat2, cx, cy, dx, dy):
                return True
    return False


def _closest_point_on_seg_km(
    px: float, py: float, ax: float, ay: float, bx: float, by: float
) -> tuple[float, float, float]:
    """Return (dist_km, closest_lon, closest_lat) from (px, py) to segment (a->b)."""
    cos_lat = max(0.35, math.cos(math.radians(py)))
    dx = (bx - ax) * cos_lat
    dy = by - ay
    seg_sq = dx * dx + dy * dy
    if seg_sq < 1e-12:
        t = 0.0
    else:
        t = (((px - ax) * cos_lat) * dx + (py - ay) * dy) / seg_sq
        t = max(0.0, min(1.0, t))
    cx = ax + t * (bx - ax)
    cy = ay + t * (by - ay)
    return haversine_km(py, px, cy, cx), cx, cy


def _enforce_chain_continuity(
    parts_meta: list[dict[str, Any]],
    hub_pts: list[tuple[float, float]],
    is_132kv: bool = False,
    edge_vec_by_id: dict[int, tuple[float, float]] | None = None,
) -> int:
    """Enforce topological flow assignment & monotonic orientation along every continuous
    non-substation wire chain.

    - Any unmapped short/dogleg part inherits its assignment from an adjacent mapped part.
    - Along every maximal degree-2 chain between substations / T-junctions, all segments
      adopt ONE dominant corridor/GSP and strictly monotonic flow orientation so marching
      flow dashes never collide head-on or diverge mid-field.
    """
    if not parts_meta:
        return 0

    # 1. Cluster endpoints per voltage/layer group within 140 m into physical junction nodes
    by_group: dict[str, list[int]] = collections.defaultdict(list)
    for idx, pm in enumerate(parts_meta):
        by_group[str(pm.get("group") or "default")].append(idx)

    total_fixed = 0
    for _grp, indices in by_group.items():
        nodes: list[list[float]] = []
        buckets: dict[tuple[int, int], list[int]] = collections.defaultdict(list)

        def get_node(lon: float, lat: float) -> int:
            cx, cy = int(math.floor(lon / 0.003)), int(math.floor(lat / 0.003))
            best_i = -1
            best_d = 0.24  # 240 m physical junction snap
            for dx in (-2, -1, 0, 1, 2):
                for dy in (-1, 0, 1):
                    for nid in buckets.get((cx + dx, cy + dy), ()):
                        nx, ny = nodes[nid]
                        d = haversine_km(lat, lon, ny, nx)
                        if d < best_d:
                            best_d = d
                            best_i = nid
            if best_i >= 0:
                return best_i
            nid = len(nodes)
            nodes.append([lon, lat])
            buckets[(cx, cy)].append(nid)
            return nid

        part_uv: dict[int, tuple[int, int]] = {}
        inc: dict[int, list[tuple[int, int]]] = collections.defaultdict(
            list
        )  # nid -> [(part_idx, end_flag: 0=start, 1=end)]
        for pidx in indices:
            coords = parts_meta[pidx]["coords"]
            u = get_node(float(coords[0][0]), float(coords[0][1]))
            v = get_node(float(coords[-1][0]), float(coords[-1][1]))
            part_uv[pidx] = (u, v)
            inc[u].append((pidx, 0))
            inc[v].append((pidx, 1))

        # Mark substation hubs (flow is allowed to converge/diverge at hubs!)
        is_hub = [False] * len(nodes)
        for nid, (nx, ny) in enumerate(nodes):
            for hx, hy in hub_pts:
                if (
                    abs(ny - hy) < 0.006
                    and abs(nx - hx) < 0.01
                    and haversine_km(ny, nx, hy, hx) <= 0.45
                ):
                    is_hub[nid] = True
                    break

        # 2. Propagate assignments to any unmapped short/dogleg segments via connected neighbours
        for _wave in range(8):
            changed = 0
            for pidx in indices:
                if parts_meta[pidx].get("assign") is not None:
                    continue
                u, v = part_uv[pidx]
                best_nb_assign = None
                best_nb_len = -1.0
                for end_nid, my_end in ((u, 0), (v, 1)):
                    for nb_idx, nb_end in inc[end_nid]:
                        if nb_idx == pidx:
                            continue
                        nb_a = parts_meta[nb_idx].get("assign")
                        if nb_a is None:
                            continue
                        nb_len = float(parts_meta[nb_idx].get("len_km") or 0.1)
                        if nb_len > best_nb_len:
                            best_nb_len = nb_len
                            # Match orientation across the shared node (my_end != nb_end means same flow sign)
                            flip = -1 if (my_end == nb_end) else 1
                            if is_132kv:
                                mode, ref, sign, share = nb_a
                                best_nb_assign = (mode, ref, sign * flip, share)
                            else:
                                eid, sign = nb_a
                                best_nb_assign = (eid, sign * flip)
                if best_nb_assign is not None:
                    parts_meta[pidx]["assign"] = best_nb_assign
                    changed += 1
                    total_fixed += 1
            if not changed:
                break

        # 3. Walk maximal non-hub degree-2 chains and enforce single dominant corridor + monotonic sign
        def is_stopper(nid: int) -> bool:
            return len(inc[nid]) != 2 or is_hub[nid]

        visited_parts: set[int] = set()
        chains: list[
            list[tuple[int, int]]
        ] = []  # each chain: [(part_idx, fwd: +1 if u->v else -1)]

        # Start from every stopper node
        for nid in range(len(nodes)):
            if not is_stopper(nid):
                continue
            for start_pidx, start_end in inc[nid]:
                if start_pidx in visited_parts:
                    continue
                chain: list[tuple[int, int]] = []
                cur_p = start_pidx
                cur_from = nid
                while cur_p not in visited_parts:
                    visited_parts.add(cur_p)
                    pu, pv = part_uv[cur_p]
                    if cur_from == pu:
                        fwd = 1
                        nxt = pv
                    else:
                        fwd = -1
                        nxt = pu
                    chain.append((cur_p, fwd))
                    if is_stopper(nxt) or nxt == cur_from:
                        break
                    # Degree-2 non-hub pass-through node: step to the other incident part
                    other_parts = [p for p, _e in inc[nxt] if p != cur_p]
                    if not other_parts:
                        break
                    cur_p = other_parts[0]
                    cur_from = nxt
                if len(chain) >= 2:
                    chains.append(chain)

        # Also catch any pure closed degree-2 loops without stoppers
        for pidx in indices:
            if pidx in visited_parts:
                continue
            chain = []
            cur_p = pidx
            cur_from = part_uv[pidx][0]
            while cur_p not in visited_parts:
                visited_parts.add(cur_p)
                pu, pv = part_uv[cur_p]
                fwd = 1 if cur_from == pu else -1
                nxt = pv if fwd == 1 else pu
                chain.append((cur_p, fwd))
                if is_stopper(nxt):
                    break
                other_parts = [p for p, _e in inc[nxt] if p != cur_p]
                if not other_parts:
                    break
                cur_p = other_parts[0]
                cur_from = nxt
            if len(chain) >= 2:
                chains.append(chain)

        # Unify each continuous chain
        for chain in chains:
            mapped = [
                (pidx, fwd, parts_meta[pidx]["assign"])
                for pidx, fwd in chain
                if parts_meta[pidx].get("assign") is not None
            ]
            if not mapped:
                continue

            if not is_132kv:
                # 400/275/HVDC: pick dominant edge_id by total physical km along the chain
                weight_by_eid: dict[int, float] = collections.defaultdict(float)
                for pidx, _fwd, (eid, _sign) in mapped:
                    weight_by_eid[int(eid)] += float(
                        parts_meta[pidx].get("len_km") or 0.1
                    )
                dom_eid = max(weight_by_eid.items(), key=lambda kv: kv[1])[0]

                # Determine chain direction (+1 along chain walk vs -1 reverse) using net chord vs ETYS edge vector
                first_p, first_fwd = chain[0]
                last_p, last_fwd = chain[-1]
                c_start = parts_meta[first_p]["coords"][0 if first_fwd == 1 else -1]
                c_end = parts_meta[last_p]["coords"][-1 if last_fwd == 1 else 0]
                cdx = (c_end[0] - c_start[0]) * 0.62
                cdy = c_end[1] - c_start[1]
                chord_len = math.hypot(cdx, cdy)
                if edge_vec_by_id and dom_eid in edge_vec_by_id and chord_len > 0.004:
                    edx, edy = edge_vec_by_id[dom_eid]
                    chain_dir = 1 if (cdx * edx + cdy * edy) >= 0 else -1
                else:
                    vote = sum(
                        float(parts_meta[pidx].get("len_km") or 0.1) * (sign * fwd)
                        for pidx, fwd, (eid, sign) in mapped
                        if int(eid) == dom_eid
                    )
                    chain_dir = 1 if vote >= 0 else -1

                for pidx, fwd in chain:
                    new_assign = (dom_eid, chain_dir * fwd)
                    if parts_meta[pidx].get("assign") != new_assign:
                        parts_meta[pidx]["assign"] = new_assign
                        total_fixed += 1
            else:
                # 132 kV: pick dominant (mode, ref_id) weighted by km (preferring 'e' > 't' > 'g')
                mode_boost = {"e": 1.4, "t": 1.25, "g": 1.0}
                weight_by_key: dict[tuple[str, Any], float] = collections.defaultdict(
                    float
                )
                share_by_key: dict[tuple[str, Any], list[tuple[float, float]]] = (
                    collections.defaultdict(list)
                )
                for pidx, _fwd, (mode, ref, _sign, share) in mapped:
                    key = (mode, ref)
                    w = float(parts_meta[pidx].get("len_km") or 0.1) * mode_boost.get(
                        mode, 1.0
                    )
                    weight_by_key[key] += w
                    share_by_key[key].append(
                        (float(parts_meta[pidx].get("len_km") or 0.1), float(share))
                    )
                dom_mode, dom_ref = max(weight_by_key.items(), key=lambda kv: kv[1])[0]
                w_tot = sum(w for w, _s in share_by_key[(dom_mode, dom_ref)]) or 1.0
                dom_share = round(
                    sum(w * s for w, s in share_by_key[(dom_mode, dom_ref)]) / w_tot, 3
                )

                # Vote on monotonic chain direction from dominant segments (or ETYS vector for Scottish 'e')
                if (
                    dom_mode == "e"
                    and edge_vec_by_id
                    and int(dom_ref) in edge_vec_by_id
                ):
                    first_p, first_fwd = chain[0]
                    last_p, last_fwd = chain[-1]
                    c_start = parts_meta[first_p]["coords"][0 if first_fwd == 1 else -1]
                    c_end = parts_meta[last_p]["coords"][-1 if last_fwd == 1 else 0]
                    cdx = (c_end[0] - c_start[0]) * 0.62
                    cdy = c_end[1] - c_start[1]
                    if math.hypot(cdx, cdy) > 0.004:
                        edx, edy = edge_vec_by_id[int(dom_ref)]
                        chain_dir = 1 if (cdx * edx + cdy * edy) >= 0 else -1
                    else:
                        vote = sum(
                            float(parts_meta[pidx].get("len_km") or 0.1) * (sign * fwd)
                            for pidx, fwd, (m, r, sign, _sh) in mapped
                            if m == dom_mode and r == dom_ref
                        )
                        chain_dir = 1 if vote >= 0 else -1
                else:
                    vote = sum(
                        float(parts_meta[pidx].get("len_km") or 0.1) * (sign * fwd)
                        for pidx, fwd, (m, r, sign, _sh) in mapped
                        if m == dom_mode and r == dom_ref
                    )
                    chain_dir = 1 if vote >= 0 else -1

                for pidx, fwd in chain:
                    new_assign = (dom_mode, dom_ref, chain_dir * fwd, dom_share)
                    if parts_meta[pidx].get("assign") != new_assign:
                        parts_meta[pidx]["assign"] = new_assign
                        total_fixed += 1

    return total_fixed


def build_132kv_traced_and_inferred(
    gsps_list: list[dict[str, Any]],
    etys_geom: list[tuple[int, int, float, float, float, float, float, float, float]],
    sites_by_id: dict[str, dict[str, Any]] | None = None,
    grid_geo: dict[str, Any] | None = None,
) -> tuple[list[list[Any]], dict[str, Any]]:
    """Heal tiny 132 kV OSM recording gaps, trace true GSP -> 132 kV -> BSP/Primary
    wire hierarchy via multi-source Dijkstra, update `primary_substations.json`, and
    generate `subtx_inferred.geojson` (healed bridges + underground urban BSP cones/pulses).
    """
    if not SUBTX_132KV_PATH.exists():
        return [], {"type": "FeatureCollection", "features": []}

    subtx_geo = json.loads(SUBTX_132KV_PATH.read_text(encoding="utf-8"))
    gsp_by_id = {g["id"]: g for g in gsps_list}
    gsp_pts = [(g["id"], float(g["lon"]), float(g["lat"])) for g in gsps_list]

    prim_payload = (
        json.loads(PRIMARY_SUBS_PATH.read_text(encoding="utf-8"))
        if PRIMARY_SUBS_PATH.exists()
        else None
    )
    prim_items_raw: list[list[Any]] = (
        list(prim_payload.get("items") or []) if prim_payload else []
    )

    # Filter out offshore wind farm collector platforms (OSPs / OTMs) accidentally scraped from OSM
    # so they are never treated as onshore DSO Bulk Supply Points receiving demand out at sea!
    _dno_land_rings: list[tuple[float, float, float, float, list[list[float]]]] = []
    _bnd_path = STATIC_DIR / "boundaries.geojson"
    if _bnd_path.exists():
        _b_geo = json.loads(_bnd_path.read_text(encoding="utf-8"))
        for _feat in _b_geo.get("features") or []:
            if (_feat.get("properties") or {}).get("kind") != "dno_region":
                continue
            _g = _feat.get("geometry") or {}
            _polys = (
                [_g["coordinates"]]
                if _g.get("type") == "Polygon"
                else (_g.get("coordinates") or [])
            )
            for _poly in _polys:
                if _poly and len(_poly[0]) >= 4:
                    _ext = _poly[0]
                    _xs = [p[0] for p in _ext]
                    _ys = [p[1] for p in _ext]
                    _dno_land_rings.append(
                        (min(_xs), max(_xs), min(_ys), max(_ys), _ext)
                    )

    def _in_gb_land(lon_v: float, lat_v: float) -> bool:
        for minx, maxx, miny, maxy, ring in _dno_land_rings:
            if lon_v < minx or lon_v > maxx or lat_v < miny or lat_v > maxy:
                continue
            inside = False
            j = len(ring) - 1
            for i in range(len(ring)):
                xi, yi = ring[i][0], ring[i][1]
                xj, yj = ring[j][0], ring[j][1]
                if ((yi > lat_v) != (yj > lat_v)) and (
                    lon_v < (xj - xi) * (lat_v - yi) / ((yj - yi) or 1e-12) + xi
                ):
                    inside = not inside
                j = i
            if inside:
                return True
        return False

    _OFFSHORE_BSP_KW = (
        " osp",
        "offshore",
        "otm",
        "gwynt y m",
        "walney ",
        "robin rigg",
        "beatrice owf",
        "humber gateway",
    )
    prim_items: list[list[Any]] = []
    removed_offshore_osps = 0
    for _r in prim_items_raw:
        _nm = str(_r[1] or "").lower()
        _tier = str(_r[2] or "")
        _lat, _lon = float(_r[8]), float(_r[9])
        _is_kw_osp = any(k in _nm for k in _OFFSHORE_BSP_KW)
        _is_marine_bsp = (
            _tier == "bsp" and bool(_dno_land_rings) and not _in_gb_land(_lon, _lat)
        )
        if _is_kw_osp or _is_marine_bsp:
            removed_offshore_osps += 1
            continue
        prim_items.append(_r)
    if removed_offshore_osps:
        print(
            f"  Pruned {removed_offshore_osps} offshore wind farm OSPs from primary_substations.json"
        )

    # 1. Extract all non-stub 132 kV segments and cluster vertices within 180 m into graph nodes
    raw_132_segs: list[dict[str, Any]] = []
    g_nodes: list[list[float]] = []  # [lon, lat]
    # Spatial hash grid (~0.005 deg cells) for fast O(1) clustering
    grid_buckets: dict[tuple[int, int], list[int]] = collections.defaultdict(list)

    def get_or_add_gnode(lon: float, lat: float) -> int:
        cx, cy = int(math.floor(lon / 0.005)), int(math.floor(lat / 0.005))
        best_i = -1
        best_d = 0.18  # 180 m snap radius
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for idx in grid_buckets.get((cx + dx, cy + dy), ()):
                    nx, ny = g_nodes[idx]
                    d = haversine_km(lat, lon, ny, nx)
                    if d < best_d:
                        best_d = d
                        best_i = idx
        if best_i >= 0:
            return best_i
        idx = len(g_nodes)
        g_nodes.append([lon, lat])
        grid_buckets[(cx, cy)].append(idx)
        return idx

    for fi, feat in enumerate(subtx_geo.get("features") or []):
        props = feat.get("properties") or {}
        role = str(props.get("role") or "dso_subtransmission")
        geom = feat.get("geometry") or {}
        if geom.get("type") == "LineString":
            coord_lists = [geom["coordinates"]]
        elif geom.get("type") == "MultiLineString":
            coord_lists = geom["coordinates"]
        else:
            continue

        for pi, cl in enumerate(coord_lists):
            if len(cl) < 2:
                continue
            p0, p1 = cl[0], cl[-1]
            poly_km = _polyline_length_km(cl)
            if poly_km < 0.02:
                continue
            u = get_or_add_gnode(float(p0[0]), float(p0[1]))
            v = get_or_add_gnode(float(p1[0]), float(p1[1]))
            if u == v:
                # Keep short/U-loop segments attached to their node instead of dropping them dead!
                v = len(g_nodes)
                g_nodes.append([float(p1[0]), float(p1[1])])
                cx_v, cy_v = (
                    int(math.floor(float(p1[0]) / 0.005)),
                    int(math.floor(float(p1[1]) / 0.005)),
                )
                grid_buckets[(cx_v, cy_v)].append(v)
            raw_132_segs.append(
                {
                    "fi": fi,
                    "pi": pi,
                    "role": role,
                    "coords": cl,
                    "u": u,
                    "v": v,
                    "len_km": max(0.2, _polyline_length_km(cl)),
                    "out_u": _endpoint_outward_unit(cl, at_start=True),
                    "out_v": _endpoint_outward_unit(cl, at_start=False),
                }
            )

    # 2. Identify dangling tips (degree == 1) and heal genuine tiny OSM recording gaps (<= 1.2 km)
    node_deg: collections.Counter[int] = collections.Counter()
    tip_dir: dict[int, tuple[float, float] | None] = {}
    tip_role: dict[int, str] = {}
    for seg in raw_132_segs:
        node_deg[seg["u"]] += 1
        node_deg[seg["v"]] += 1
        tip_dir[seg["u"]] = seg["out_u"]
        tip_dir[seg["v"]] = seg["out_v"]
        tip_role[seg["u"]] = seg["role"]
        tip_role[seg["v"]] = seg["role"]

    dangling = [nid for nid, deg in node_deg.items() if deg == 1]

    # Collect substation yard points (GSPs + BSPs) for substation-compound gap stitching
    sub_yards: list[tuple[float, float]] = [(gx, gy) for _, gx, gy in gsp_pts]
    for row in prim_items:
        if len(row) >= 10 and row[2] == "bsp":
            sub_yards.append((float(row[9]), float(row[8])))

    def near_sub_yard(lon: float, lat: float) -> bool:
        for sx, sy in sub_yards:
            if (
                abs(lat - sy) < 0.008
                and abs(lon - sx) < 0.014
                and haversine_km(lat, lon, sy, sx) <= 0.65
            ):
                return True
        return False

    tip_in_yard = {
        nid: near_sub_yard(g_nodes[nid][0], g_nodes[nid][1]) for nid in dangling
    }

    # Gather candidate gap bridges sorted shortest-first
    gap_candidates: list[tuple[float, int, int, str]] = []
    for i in range(len(dangling)):
        a = dangling[i]
        ax, ay = g_nodes[a]
        dir_a = tip_dir.get(a)
        for j in range(i + 1, len(dangling)):
            b = dangling[j]
            bx, by = g_nodes[b]
            if abs(ay - by) > 0.014 or abs(ax - bx) > 0.025:
                continue
            d_km = haversine_km(ay, ax, by, bx)
            if d_km > 1.2 or d_km < 0.05:
                continue

            cos_lat = max(0.35, math.cos(math.radians((ay + by) * 0.5)))
            vx = (bx - ax) * 111.32 * cos_lat
            vy = (by - ay) * 111.32
            vn = math.hypot(vx, vy)
            if vn < 1e-6:
                continue
            ux_ab, uy_ab = vx / vn, vy / vn

            # Check collinearity (tips pointing toward each other)
            collinear = False
            if dir_a and tip_dir.get(b):
                db = tip_dir[b]
                dot_a = dir_a[0] * ux_ab + dir_a[1] * uy_ab
                dot_b = -(db[0] * ux_ab + db[1] * uy_ab)
                if dot_a >= 0.45 and dot_b >= 0.45:
                    collinear = True

            # Accept if:
            #   (1) Very tiny gap <= 0.42 km (e.g. motorway/river crossing or unjoined node), OR
            #   (2) Collinear gap <= 1.2 km, OR
            #   (3) Both tips inside/next to substation yard and <= 0.85 km apart
            if d_km <= 0.42:
                gap_candidates.append((d_km, a, b, "micro_gap"))
            elif collinear and d_km <= 1.2:
                gap_candidates.append((d_km, a, b, "collinear"))
            elif d_km <= 0.85 and tip_in_yard[a] and tip_in_yard[b]:
                gap_candidates.append((d_km, a, b, "substation_yard"))

    gap_candidates.sort(key=lambda x: x[0])
    healed_used: set[int] = set()
    healed_bridges: list[dict[str, Any]] = []
    for d_km, a, b, reason in gap_candidates:
        if a in healed_used or b in healed_used:
            continue
        healed_used.add(a)
        healed_used.add(b)
        role = (
            "transmission_scotland"
            if tip_role.get(a) == "transmission_scotland"
            or tip_role.get(b) == "transmission_scotland"
            else "dso_subtransmission"
        )
        healed_bridges.append(
            {
                "u": a,
                "v": b,
                "len_km": d_km,
                "reason": reason,
                "role": role,
                "coords": [
                    [round(g_nodes[a][0], 5), round(g_nodes[a][1], 5)],
                    [round(g_nodes[b][0], 5), round(g_nodes[b][1], 5)],
                ],
            }
        )

    # 3. Build unified 132 kV adjacency graph (real lines + healed bridges) and run
    #    multi-source Dijkstra outward from all 338 GSPs!
    n_gnodes = len(g_nodes)
    adj_132: list[list[tuple[int, float]]] = [[] for _ in range(n_gnodes)]
    for seg in raw_132_segs:
        adj_132[seg["u"]].append((seg["v"], seg["len_km"]))
        adj_132[seg["v"]].append((seg["u"], seg["len_km"]))
    for br in healed_bridges:
        adj_132[br["u"]].append((br["v"], br["len_km"]))
        adj_132[br["v"]].append((br["u"], br["len_km"]))

    # Seed every 132 kV node within 1.5 km of its nearest GSP
    node_dist = [1e9] * n_gnodes
    node_gsp: list[str] = [""] * n_gnodes
    pq: list[tuple[float, int, str]] = []

    for nid, (nx, ny) in enumerate(g_nodes):
        best_gid = ""
        best_d = 1.5  # km snap radius to GSP compound
        for gid, gx, gy in gsp_pts:
            if abs(ny - gy) > 0.02 or abs(nx - gx) > 0.035:
                continue
            d = haversine_km(ny, nx, gy, gx)
            if d < best_d:
                best_d = d
                best_gid = gid
        if best_gid:
            node_dist[nid] = best_d
            node_gsp[nid] = best_gid
            heapq.heappush(pq, (best_d, nid, best_gid))

    MAX_WIRE_TRACE_KM = 65.0
    while pq:
        d_cur, u, gid = heapq.heappop(pq)
        if d_cur > node_dist[u] + 1e-6 or d_cur > MAX_WIRE_TRACE_KM:
            continue
        for nb, w_km in adj_132[u]:
            nd = d_cur + w_km
            if nd < node_dist[nb] and nd <= MAX_WIRE_TRACE_KM:
                node_dist[nb] = nd
                node_gsp[nb] = gid
                heapq.heappush(pq, (nd, nb, gid))

    traced_node_count = sum(1 for g in node_gsp if g)

    # 4. Update `primary_substations.json` with wire-traced parent GSP wherever a 132 kV
    #    line reaches the BSP or Primary (prioritizing wire connectivity over crow-flies distance!)
    # Spatial hash of all 132 kV nodes for fast substation lookup
    traced_bsps_pts: list[tuple[float, float, str]] = []
    prim_traced_count = 0
    prim_reassigned_count = 0

    for row in prim_items:
        # row: [id, name, tier, kv, v_label, op, gsp_id, dno_id, lat, lon, (optional traced)]
        if len(row) < 10:
            continue
        tier = str(row[2])
        old_gid = str(row[6] or "")
        lat, lon = float(row[8]), float(row[9])
        search_r = 1.35 if tier == "bsp" else 0.75

        cx, cy = int(math.floor(lon / 0.005)), int(math.floor(lat / 0.005))
        cell_span_x = 5
        cell_span_y = 3
        best_gid = ""
        best_score = 1e9
        for dx in range(-cell_span_x, cell_span_x + 1):
            for dy in range(-cell_span_y, cell_span_y + 1):
                for nid in grid_buckets.get((cx + dx, cy + dy), ()):
                    gid = node_gsp[nid]
                    if not gid:
                        continue
                    nx, ny = g_nodes[nid]
                    d_snap = haversine_km(lat, lon, ny, nx)
                    if d_snap <= search_r:
                        # Prefer closest wire snap; tie-break by shorter wire trace distance
                        score = d_snap + node_dist[nid] * 0.015
                        if score < best_score:
                            best_score = score
                            best_gid = gid

        traced_flag = 1 if best_gid else 0
        if best_gid:
            if best_gid != old_gid:
                prim_reassigned_count += 1
            row[6] = best_gid
            if (
                best_gid in gsp_by_id
                and gsp_by_id[best_gid].get("dno_region_id") is not None
            ):
                row[7] = int(gsp_by_id[best_gid]["dno_region_id"])
            prim_traced_count += 1
            if tier == "bsp":
                traced_bsps_pts.append((lon, lat, best_gid))

        if len(row) >= 11:
            row[10] = traced_flag
        else:
            row.append(traced_flag)

    # Second pass: 66/33 kV primaries without direct 132 kV touch inherit from a wire-traced
    # parent 132 kV BSP within 3.5 km (same side of any major estuary)
    for row in prim_items:
        if len(row) < 11 or row[10] == 1 or row[2] == "bsp":
            continue
        lat, lon = float(row[8]), float(row[9])
        old_gid = str(row[6] or "")
        best_gid = ""
        best_d = 3.5
        for bx, by, bgid in traced_bsps_pts:
            if abs(lat - by) > 0.04 or abs(lon - bx) > 0.06:
                continue
            if crosses_major_estuary(lon, lat, bx, by):
                continue
            d = haversine_km(lat, lon, by, bx)
            if d < best_d:
                best_d = d
                best_gid = bgid
        if best_gid:
            if best_gid != old_gid:
                prim_reassigned_count += 1
            row[6] = best_gid
            if (
                best_gid in gsp_by_id
                and gsp_by_id[best_gid].get("dno_region_id") is not None
            ):
                row[7] = int(gsp_by_id[best_gid]["dno_region_id"])
            row[10] = 1
            prim_traced_count += 1

    # Estuary hygiene pass: if an unwired BSP or Primary still points to a crow-flies GSP
    # on the opposite side of a major estuary (e.g. Firth of Clyde, Severn, Forth), reassign
    # it to the closest same-side GSP within 18 km.
    estuary_gsp_fixes = 0
    for row in prim_items:
        if len(row) < 11 or row[10] == 1:
            continue
        lat, lon = float(row[8]), float(row[9])
        gid = str(row[6] or "")
        if gid in gsp_by_id:
            gx, gy = float(gsp_by_id[gid]["lon"]), float(gsp_by_id[gid]["lat"])
            if crosses_major_estuary(lon, lat, gx, gy):
                best_same_gid = ""
                best_same_d = 18.0
                for cand_gid, cand_gx, cand_gy in gsp_pts:
                    if abs(lat - cand_gy) > 0.2 or abs(lon - cand_gx) > 0.35:
                        continue
                    if crosses_major_estuary(lon, lat, cand_gx, cand_gy):
                        continue
                    cd = haversine_km(lat, lon, cand_gy, cand_gx)
                    if cd < best_same_d:
                        best_same_d = cd
                        best_same_gid = cand_gid
                if best_same_gid:
                    row[6] = best_same_gid
                    if (
                        best_same_gid in gsp_by_id
                        and gsp_by_id[best_same_gid].get("dno_region_id") is not None
                    ):
                        row[7] = int(gsp_by_id[best_same_gid]["dno_region_id"])
                    estuary_gsp_fixes += 1

    # Third pass: assign each 66/33 kV Primary Substation its nearest same-side upstream 132 kV BSP
    # (or direct GSP if closer) so local city zoom (9.6+) can render slender illustrative
    # 66/33 kV distribution cones & pulses fanning out from each BSP/GSP to its primaries.
    bsp_lookup_pts = [
        (int(row[0]), float(row[8]), float(row[9]), row[7])
        for row in prim_items
        if len(row) >= 10 and row[2] == "bsp"
    ]
    prim_bsp_links = 0
    prim_gsp_links = 0
    for row in prim_items:
        if len(row) < 11:
            continue
        if row[2] != "primary":
            if len(row) >= 12:
                row[11] = None
            else:
                row.append(None)
            continue

        lat, lon, dno_id = float(row[8]), float(row[9]), row[7]
        gid = str(row[6] or "")
        # Distance to assigned parent GSP (ignore if across a major estuary)
        gsp_d = 999.0
        if gid in gsp_by_id:
            gx, gy = float(gsp_by_id[gid]["lon"]), float(gsp_by_id[gid]["lat"])
            if not crosses_major_estuary(lon, lat, gx, gy):
                gsp_d = haversine_km(lat, lon, gy, gx)

        best_bsp_id = None
        best_bsp_d = 10.0
        for bid, blat, blon, bdno in bsp_lookup_pts:
            if abs(lat - blat) > 0.12 or abs(lon - blon) > 0.20:
                continue
            if crosses_major_estuary(lon, lat, blon, blat):
                continue
            d = haversine_km(lat, lon, blat, blon)
            # Slight preference for same-DNO BSP
            eff_d = d if (bdno == dno_id or bdno is None or dno_id is None) else d + 2.5
            if eff_d < best_bsp_d:
                best_bsp_d = eff_d
                best_bsp_id = bid

        # Use nearest BSP if it's closer than the parent GSP (or within 1.15x of it)
        if best_bsp_id is not None and best_bsp_d <= min(10.0, gsp_d * 1.15):
            parent_bsp = best_bsp_id
            prim_bsp_links += 1
        else:
            parent_bsp = None
            if gsp_d <= 10.0:
                prim_gsp_links += 1

        if len(row) >= 12:
            row[11] = parent_bsp
        else:
            row.append(parent_bsp)

    if prim_payload is not None:
        prim_payload["items"] = prim_items
        prim_payload["count"] = len(prim_items)
        prim_payload["bsp_count"] = sum(1 for r in prim_items if r[2] == "bsp")
        prim_payload["primary_count"] = sum(1 for r in prim_items if r[2] == "primary")
        prim_payload["counts"] = {
            "total": prim_payload["count"],
            "bsp": prim_payload["bsp_count"],
            "primary": prim_payload["primary_count"],
        }
        prim_payload["fields"] = [
            "id",
            "name",
            "tier",
            "kv",
            "v_label",
            "op",
            "gsp_id",
            "dno_id",
            "lat",
            "lon",
            "traced",
            "parent_bsp_id",
        ]
        PRIMARY_SUBS_PATH.write_text(
            json.dumps(prim_payload, separators=(",", ":")), encoding="utf-8"
        )
    print(
        f"  Primary feeders (66/33 kV): {prim_bsp_links} linked to upstream 132 kV BSP + "
        f"{prim_gsp_links} linked directly to GSP ({estuary_gsp_fixes} cross-estuary GSP links fixed)"
    )

    # Build downstream primary lookup per GSP for radial tie-breaking on isolated fragments
    prim_by_gsp: dict[str, list[tuple[float, float]]] = collections.defaultdict(list)
    for row in prim_items:
        if len(row) >= 10 and row[6]:
            prim_by_gsp[str(row[6])].append((float(row[9]), float(row[8])))

    # 5. Build `subtx_segments` for `flow_model.json`:
    #    - Scotland ETYS-matched 132 kV: [fi, pi, "e", edge_id, sign, 1.0]
    #    - Wire-traced 132 kV:           [fi, pi, "t", gsp_id, sign, share]
    #    - Isolated radial fallback:     [fi, pi, "g", gsp_id, sign, share]
    subtx_segments: list[list[Any]] = []
    subtx_etys_hits = 0
    subtx_traced_hits = 0
    subtx_radial_hits = 0

    pending_gsp_segs: list[tuple[int, int, str, str, int, float]] = []
    gsp_feeder_counts: collections.Counter[str] = collections.Counter()

    for seg in raw_132_segs:
        fi, pi, role, cl = seg["fi"], seg["pi"], seg["role"], seg["coords"]
        p0, p1 = cl[0], cl[-1]
        pm = cl[len(cl) // 2]
        seg_dx = (p1[0] - p0[0]) * 0.62
        seg_dy = p1[1] - p0[1]
        seg_len = math.hypot(seg_dx, seg_dy)
        if seg_len < 1e-6:
            # U-loop fallback vector (start -> midpoint)
            seg_dx = (pm[0] - p0[0]) * 0.62
            seg_dy = pm[1] - p0[1]
            seg_len = max(1e-6, math.hypot(seg_dx, seg_dy))

        # (a) Scottish 132 kV transmission: prefer solved ETYS 132 kV DC corridor
        if role == "transmission_scotland":
            ux_p, uy_p = seg_dx / seg_len, seg_dy / seg_len
            best_eid = None
            best_sign = 1
            best_cost = 1e9
            for eid, ekv, ax, ay, bx, by, edx, edy, _enorm in etys_geom:
                if ekv > 132:
                    continue
                if (
                    pm[0] < min(ax, bx) - 0.25
                    or pm[0] > max(ax, bx) + 0.25
                    or pm[1] < min(ay, by) - 0.25
                    or pm[1] > max(ay, by) + 0.25
                ):
                    continue
                dot = ux_p * edx + uy_p * edy
                abs_dot = abs(dot)
                if abs_dot < 0.40:
                    continue
                d_mid = point_to_segment_dist_deg(pm[0], pm[1], ax, ay, bx, by)
                d_p0 = point_to_segment_dist_deg(p0[0], p0[1], ax, ay, bx, by)
                d_p1 = point_to_segment_dist_deg(p1[0], p1[1], ax, ay, bx, by)
                gdist = 0.50 * d_mid + 0.25 * d_p0 + 0.25 * d_p1
                if gdist > 0.16:
                    continue
                cost = gdist + (1.0 - abs_dot) * 0.08
                if cost < best_cost:
                    best_cost = cost
                    best_eid = eid
                    best_sign = 1 if dot >= 0 else -1
            if best_eid is not None:
                subtx_segments.append([fi, pi, "e", best_eid, best_sign, 1.0])
                subtx_etys_hits += 1
                continue

        # (b) Wire-traced 132 kV hierarchy (GSP -> healed 132 kV network -> BSP/Primary)
        u, v = seg["u"], seg["v"]
        gu, gv = node_gsp[u], node_gsp[v]
        if gu or gv:
            du, dv = node_dist[u], node_dist[v]
            if du <= dv:
                gid = gu or gv
                sign = 1
                wire_km = du + seg["len_km"] * 0.5
            else:
                gid = gv or gu
                sign = -1
                wire_km = dv + seg["len_km"] * 0.5
            pending_gsp_segs.append((fi, pi, "t", gid, sign, wire_km))
            gsp_feeder_counts[gid] += 1
            continue

        # (c) Unreachable rural fragment fallback: radial outward from nearest GSP
        best_gid = ""
        best_gx, best_gy = 0.0, 0.0
        best_gd = 1e12
        for gid, gx, gy in gsp_pts:
            d = ((pm[0] - gx) * 0.62) ** 2 + (pm[1] - gy) ** 2
            if d < best_gd:
                best_gd = d
                best_gid = gid
                best_gx, best_gy = gx, gy
        if not best_gid:
            continue
        d0 = math.hypot((p0[0] - best_gx) * 0.62, p0[1] - best_gy)
        d1 = math.hypot((p1[0] - best_gx) * 0.62, p1[1] - best_gy)
        if abs(d1 - d0) >= 0.0025:
            sign = 1 if d0 < d1 else -1
        else:
            child_pts = prim_by_gsp.get(best_gid) or []
            if child_pts:
                near_c = min(
                    child_pts,
                    key=lambda pt: ((pm[0] - pt[0]) * 0.62) ** 2 + (pm[1] - pt[1]) ** 2,
                )
                dc0 = math.hypot((p0[0] - near_c[0]) * 0.62, p0[1] - near_c[1])
                dc1 = math.hypot((p1[0] - near_c[0]) * 0.62, p1[1] - near_c[1])
                sign = 1 if dc1 < dc0 else -1
            else:
                sign = 1 if d0 <= d1 else -1
        d_mid_km = haversine_km(pm[1], pm[0], best_gy, best_gx)
        pending_gsp_segs.append((fi, pi, "g", best_gid, sign, d_mid_km))
        gsp_feeder_counts[best_gid] += 1

    for fi, pi, mode, gid, sign, d_km in pending_gsp_segs:
        n_feeders = max(2, gsp_feeder_counts[gid])
        share = (1.0 / math.sqrt(n_feeders)) * math.exp(-d_km / 40.0)
        share = round(max(0.08, min(0.48, share)), 3)
        subtx_segments.append([fi, pi, mode, gid, sign, share])
        if mode == "t":
            subtx_traced_hits += 1
        else:
            subtx_radial_hits += 1

    # 5b. Enforce topological chain continuity & monotonic direction along all 132 kV lines
    #     so marching flow pulses never collide head-on or diverge mid-span!
    subtx_assign_map = {(s[0], s[1]): (s[2], s[3], s[4], s[5]) for s in subtx_segments}
    subtx_parts_meta: list[dict[str, Any]] = []
    for seg in raw_132_segs:
        key = (seg["fi"], seg["pi"])
        subtx_parts_meta.append(
            {
                "fi": seg["fi"],
                "pi": seg["pi"],
                "group": "132kv",
                "coords": seg["coords"],
                "len_km": seg["len_km"],
                "assign": subtx_assign_map.get(key),
            }
        )
    sub_hub_pts: list[tuple[float, float]] = [(gx, gy) for _, gx, gy in gsp_pts]
    if sites_by_id:
        for sdata in sites_by_id.values():
            sub_hub_pts.append((float(sdata["lon"]), float(sdata["lat"])))
    for row in prim_items:
        if len(row) >= 10:
            sub_hub_pts.append((float(row[9]), float(row[8])))
    etys_vec_132 = {
        eid: (edx, edy) for eid, _kv, _ax, _ay, _bx, _by, edx, edy, _n in etys_geom
    }
    subtx_chain_fixes = _enforce_chain_continuity(
        subtx_parts_meta, sub_hub_pts, is_132kv=True, edge_vec_by_id=etys_vec_132
    )
    subtx_segments = [
        [
            pm["fi"],
            pm["pi"],
            pm["assign"][0],
            pm["assign"][1],
            pm["assign"][2],
            pm["assign"][3],
        ]
        for pm in subtx_parts_meta
        if pm.get("assign") is not None
    ]
    subtx_etys_hits = sum(1 for s in subtx_segments if s[2] == "e")
    subtx_traced_hits = sum(1 for s in subtx_segments if s[2] == "t")
    subtx_radial_hits = sum(1 for s in subtx_segments if s[2] == "g")
    print(
        f"  132 kV chain continuity pass: unified/reoriented {subtx_chain_fixes} segments ({len(subtx_segments)}/{len(raw_132_segs)} live)"
    )

    # 6. Build `subtx_inferred.geojson`:
    #    (i)  Healed 132 kV gap bridges (oriented outward along wire-traced flow)
    #    (ii) City-centre underground translucent cones + pulse centrelines for unwired 132 kV BSPs
    inferred_features: list[dict[str, Any]] = []

    for idx_b, br in enumerate(healed_bridges):
        u, v = br["u"], br["v"]
        gu, gv = node_gsp[u], node_gsp[v]
        coords = list(br["coords"])
        gid = ""
        share = 0.22
        if gu or gv:
            if node_dist[u] <= node_dist[v]:
                gid = gu or gv
                wire_km = node_dist[u] + br["len_km"] * 0.5
            else:
                gid = gv or gu
                coords.reverse()
                wire_km = node_dist[v] + br["len_km"] * 0.5
            n_feeders = max(2, gsp_feeder_counts.get(gid, 4))
            share = round(
                max(
                    0.08,
                    min(0.45, (1.0 / math.sqrt(n_feeders)) * math.exp(-wire_km / 40.0)),
                ),
                3,
            )

        inferred_features.append(
            {
                "type": "Feature",
                "geometry": {"type": "LineString", "coordinates": coords},
                "properties": {
                    "id": f"bridge-{idx_b}",
                    "kind": "healed_bridge",
                    "role": br["role"],
                    "reason": br["reason"],
                    "dist_m": int(round(br["len_km"] * 1000)),
                    "gsp_id": gid,
                    "gsp_name": gsp_by_id[gid]["name"] if gid in gsp_by_id else "",
                    "share": share,
                },
            }
        )

    # Identify unwired 132 kV BSPs (no overhead 132 kV node within 1.5 km) within 15 km of parent GSP
    underground_bsp_count = 0
    for row in prim_items:
        if len(row) < 11 or row[2] != "bsp":
            continue
        bsp_id, bsp_name, _, _, _, _, gid, _, blat, blon, traced_flag = row[:11]
        if traced_flag == 1 or not gid or gid not in gsp_by_id:
            continue
        # Confirm no overhead 132 kV node within 1.5 km
        cx, cy = int(math.floor(blon / 0.005)), int(math.floor(blat / 0.005))
        has_overhead = False
        for dx in range(-5, 6):
            for dy in range(-3, 4):
                for nid in grid_buckets.get((cx + dx, cy + dy), ()):
                    nx, ny = g_nodes[nid]
                    if haversine_km(blat, blon, ny, nx) <= 1.5:
                        has_overhead = True
                        break
                if has_overhead:
                    break
            if has_overhead:
                break
        if has_overhead:
            continue

        parent = gsp_by_id[gid]
        glat, glon = float(parent["lat"]), float(parent["lon"])
        dist_km = haversine_km(glat, glon, blat, blon)
        if (
            dist_km < 0.45
            or dist_km > 7.5
            or crosses_major_estuary(glon, glat, blon, blat)
        ):
            continue

        cone_ring = _build_underground_cone_polygon(glon, glat, blon, blat)
        if not cone_ring:
            continue
        underground_bsp_count += 1
        n_feeders = max(3, gsp_feeder_counts.get(gid, 4) + 2)
        share = round(
            max(
                0.10,
                min(0.38, (1.0 / math.sqrt(n_feeders)) * math.exp(-dist_km / 28.0)),
            ),
            3,
        )

        inferred_features.append(
            {
                "type": "Feature",
                "geometry": {"type": "Polygon", "coordinates": [cone_ring]},
                "properties": {
                    "id": f"ug-cone-{bsp_id}",
                    "kind": "underground_cone",
                    "gsp_id": gid,
                    "gsp_name": parent["name"],
                    "bsp_id": bsp_id,
                    "bsp_name": bsp_name,
                    "dist_km": round(dist_km, 1),
                    "share": share,
                },
            }
        )
        inferred_features.append(
            {
                "type": "Feature",
                "geometry": {
                    "type": "LineString",
                    "coordinates": [
                        [round(glon, 5), round(glat, 5)],
                        [round(blon, 5), round(blat, 5)],
                    ],
                },
                "properties": {
                    "id": f"ug-pulse-{bsp_id}",
                    "kind": "underground_pulse",
                    "gsp_id": gid,
                    "gsp_name": parent["name"],
                    "bsp_id": bsp_id,
                    "bsp_name": bsp_name,
                    "dist_km": round(dist_km, 1),
                    "share": share,
                },
            }
        )

    # 6. Connect marooned underground ETYS transmission substations & GSPs (> 220 m from any
    #    OSM overhead 400/275/132 kV line) via subtle dashed `underground_tx` buried feeders:
    #    - Tap onto a nearby passing matching-voltage OSM line within 2.2 km (e.g. Dumbarton -> 132 kV),
    #    - Otherwise link along real ETYS underground circuit neighbour(s) (e.g. Kilbowie, Dinorwig, London).
    ug_tx_count = 0
    if sites_by_id is not None:
        # Spatial grid of all OSM segments (0.04 deg cells ~ 4.4 km)
        osm_segs: list[tuple[float, float, float, float, int]] = []
        osm_seg_buckets: dict[tuple[int, int], list[int]] = collections.defaultdict(
            list
        )
        CELL_SZ = 0.04

        def _index_osm_coords(coords: list[list[float]], kv_val: int) -> None:
            for i in range(len(coords) - 1):
                ax, ay = float(coords[i][0]), float(coords[i][1])
                bx, by = float(coords[i + 1][0]), float(coords[i + 1][1])
                sidx = len(osm_segs)
                osm_segs.append((ax, ay, bx, by, kv_val))
                x0 = int(math.floor(min(ax, bx) / CELL_SZ))
                x1 = int(math.floor(max(ax, bx) / CELL_SZ))
                y0 = int(math.floor(min(ay, by) / CELL_SZ))
                y1 = int(math.floor(max(ay, by) / CELL_SZ))
                for gx in range(x0, x1 + 1):
                    for gy in range(y0, y1 + 1):
                        osm_seg_buckets[(gx, gy)].append(sidx)

        if grid_geo:
            for feat in grid_geo.get("features") or []:
                props = feat.get("properties") or {}
                layer_name = str(props.get("layer") or "")
                if layer_name == "construction" or props.get("hvdc_kind") in (
                    "interconnector",
                    "subsea_ac",
                ):
                    continue
                kv_val = (
                    400
                    if layer_name in ("400kv", "hvdc")
                    else (275 if layer_name == "275kv" else 132)
                )
                geom = feat.get("geometry") or {}
                if geom.get("type") == "LineString":
                    _index_osm_coords(geom["coordinates"], kv_val)
                elif geom.get("type") == "MultiLineString":
                    for cl in geom["coordinates"]:
                        _index_osm_coords(cl, kv_val)

        for feat in subtx_geo.get("features") or []:
            geom = feat.get("geometry") or {}
            if geom.get("type") == "LineString":
                _index_osm_coords(geom["coordinates"], 132)
            elif geom.get("type") == "MultiLineString":
                for cl in geom["coordinates"]:
                    _index_osm_coords(cl, 132)

        def _nearest_osm_point(
            lon: float, lat: float, max_km: float, allowed_kvs: set[int] | None = None
        ) -> tuple[float, float, float, int] | None:
            cx, cy = int(math.floor(lon / CELL_SZ)), int(math.floor(lat / CELL_SZ))
            span = max(1, int(math.ceil((max_km / 65.0) / CELL_SZ)) + 1)
            best: tuple[float, float, float, int] | None = None
            seen_s: set[int] = set()
            for dx in range(-span, span + 1):
                for dy in range(-span, span + 1):
                    for sidx in osm_seg_buckets.get((cx + dx, cy + dy), ()):
                        if sidx in seen_s:
                            continue
                        seen_s.add(sidx)
                        ax, ay, bx, by, skv = osm_segs[sidx]
                        if allowed_kvs is not None and skv not in allowed_kvs:
                            continue
                        d_km, px, py = _closest_point_on_seg_km(
                            lon, lat, ax, ay, bx, by
                        )
                        if d_km <= max_km and (best is None or d_km < best[0]):
                            best = (d_km, px, py, skv)
            return best

        emitted_ug_pairs: set[tuple[str, str]] = set()
        connected_by_sealing_end: set[str] = set()
        etys_site_coords = [
            (sid, float(s["lon"]), float(s["lat"])) for sid, s in sites_by_id.items()
        ]

        # Precompute which ETYS sites / GSPs are currently marooned (> 240 m from any OSM line)
        marooned_sites: list[tuple[str, str, float, float, int]] = []
        for sid, sdata in sorted(sites_by_id.items()):
            slon, slat = float(sdata["lon"]), float(sdata["lat"])
            if _nearest_osm_point(slon, slat, max_km=0.24) is None:
                marooned_sites.append(
                    (
                        sid,
                        str(sdata.get("name") or sid),
                        slon,
                        slat,
                        int(sdata.get("max_kv") or 132),
                    )
                )

        # (a0) Cable-sealing-end continuations: connect real OSM dead-end pylon tips cleanly
        #      into their nearby substation (e.g. Mid Calder 132 kV tip -> Livingston East 2.7 km,
        #      Bathgate 132 kV tip -> Drumcross 3.0 km) instead of leaving dead ends in mid-air
        #      and drawing 12 km straight bypass lines over them!
        healed_tip_nids: set[int] = set()
        for br in healed_bridges:
            healed_tip_nids.add(br["u"])
            healed_tip_nids.add(br["v"])

        all_sub_targets: list[
            tuple[str, str, float, float, int, bool]
        ] = []  # (id, name, lon, lat, kv, is_marooned)
        marooned_id_set = {m[0] for m in marooned_sites}
        for sid, sdata in sites_by_id.items():
            all_sub_targets.append(
                (
                    sid,
                    str(sdata.get("name") or sid),
                    float(sdata["lon"]),
                    float(sdata["lat"]),
                    int(sdata.get("max_kv") or 132),
                    sid in marooned_id_set,
                )
            )
        for row in prim_items:
            if len(row) >= 10 and row[2] == "bsp":
                all_sub_targets.append(
                    (
                        f"bsp-{row[0]}",
                        str(row[1]),
                        float(row[9]),
                        float(row[8]),
                        132,
                        False,
                    )
                )

        sealing_end_count = 0
        for nid in dangling:
            if nid in healed_tip_nids:
                continue
            tx, ty = g_nodes[nid]
            # Check if this tip is already right inside a substation (< 0.35 km)
            already_at_sub = any(
                abs(ty - slat) < 0.005
                and abs(tx - slon) < 0.008
                and haversine_km(ty, tx, slat, slon) <= 0.35
                for _sid, _sn, slon, slat, _kv, _m in all_sub_targets
            )
            if already_at_sub:
                continue

            # Priority 1: nearest marooned ETYS/GSP hub within 4.2 km (same side of estuary)
            best_t = None
            best_score = 1e9
            for sid, sname, slon, slat, _skv, is_mar in all_sub_targets:
                max_r = 4.2 if is_mar else 2.6
                if abs(ty - slat) > max_r / 90.0 or abs(tx - slon) > max_r / 50.0:
                    continue
                d_km = haversine_km(ty, tx, slat, slon)
                if d_km <= 0.35 or d_km > max_r:
                    continue
                if crosses_major_estuary(tx, ty, slon, slat):
                    continue
                # Strongly prefer feeding a currently marooned substation (like Livingston East / Drumcross!)
                score = d_km * (0.45 if is_mar else 1.0)
                if score < best_score:
                    best_score = score
                    best_t = (sid, sname, slon, slat, d_km, is_mar)

            if best_t is not None:
                sid, sname, slon, slat, d_km, is_mar = best_t
                sealing_end_count += 1
                ug_tx_count += 1
                if not sid.startswith("bsp-"):
                    connected_by_sealing_end.add(sid)
                inferred_features.append(
                    {
                        "type": "Feature",
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [
                                [round(tx, 5), round(ty, 5)],
                                [round(slon, 5), round(slat, 5)],
                            ],
                        },
                        "properties": {
                            "id": f"ug-seal-132-{nid}-{sid}",
                            "kind": "underground_tx",
                            "kv": 132,
                            "site_id": sid if not sid.startswith("bsp-") else "",
                            "name": f"{sname} Underground Cable Entry",
                            "dist_km": round(d_km, 2),
                            "note": f"Buried 132 kV continuation from OSM overhead sealing end into {sname} ({d_km:.1f} km)",
                        },
                    }
                )

        # Also bridge dangling 400/275 kV dead-end tips in grid_lines.geojson within 3.8 km of an ETYS/GSP hub
        if grid_geo:
            hv_ep_list: list[tuple[float, float, int]] = []
            for feat in grid_geo.get("features") or []:
                props = feat.get("properties") or {}
                lay = str(props.get("layer") or "")
                if lay not in ("400kv", "275kv"):
                    continue
                kv_v = 400 if lay == "400kv" else 275
                geom = feat.get("geometry") or {}
                cls = (
                    [geom["coordinates"]]
                    if geom.get("type") == "LineString"
                    else (geom.get("coordinates") or [])
                )
                for cl in cls:
                    if len(cl) >= 2:
                        hv_ep_list.append((float(cl[0][0]), float(cl[0][1]), kv_v))
                        hv_ep_list.append((float(cl[-1][0]), float(cl[-1][1]), kv_v))
            for idx_e, (tx, ty, kv_v) in enumerate(hv_ep_list):
                deg_e = sum(
                    1
                    for j_e, (ox, oy, _okv) in enumerate(hv_ep_list)
                    if j_e != idx_e
                    and abs(ty - oy) < 0.003
                    and abs(tx - ox) < 0.005
                    and haversine_km(ty, tx, oy, ox) <= 0.14
                )
                if deg_e > 0:
                    continue
                already_at = any(
                    abs(ty - slat) < 0.005
                    and abs(tx - slon) < 0.008
                    and haversine_km(ty, tx, slat, slon) <= 0.35
                    for _sid, _sn, slon, slat, _kv, _m in all_sub_targets
                    if not _sid.startswith("bsp-")
                )
                if already_at:
                    continue
                best_hv = None
                best_hv_d = 3.8
                for sid, sname, slon, slat, _skv, is_mar in all_sub_targets:
                    if sid.startswith("bsp-"):
                        continue
                    max_r = 3.8 if is_mar else 2.2
                    if abs(ty - slat) > max_r / 90.0 or abs(tx - slon) > max_r / 50.0:
                        continue
                    d_km = haversine_km(ty, tx, slat, slon)
                    if (
                        0.35 < d_km <= max_r
                        and not crosses_major_estuary(tx, ty, slon, slat)
                        and d_km < best_hv_d
                    ):
                        best_hv_d = d_km
                        best_hv = (sid, sname, slon, slat, d_km)
                if best_hv is not None:
                    sid, sname, slon, slat, d_km = best_hv
                    sealing_end_count += 1
                    ug_tx_count += 1
                    connected_by_sealing_end.add(sid)
                    inferred_features.append(
                        {
                            "type": "Feature",
                            "geometry": {
                                "type": "LineString",
                                "coordinates": [
                                    [round(tx, 5), round(ty, 5)],
                                    [round(slon, 5), round(slat, 5)],
                                ],
                            },
                            "properties": {
                                "id": f"ug-seal-{kv_v}-{idx_e}-{sid}",
                                "kind": "underground_tx",
                                "kv": kv_v,
                                "site_id": sid,
                                "name": f"{sname} {kv_v} kV Underground Entry",
                                "dist_km": round(d_km, 2),
                                "note": f"Buried {kv_v} kV continuation from overhead sealing end into {sname} ({d_km:.1f} km)",
                            },
                        }
                    )

        # (a) Remaining marooned ETYS transmission sites (not already reached by sealing-end continuations)
        for sid, sdata in sorted(sites_by_id.items()):
            if sid in connected_by_sealing_end:
                continue
            slon, slat = float(sdata["lon"]), float(sdata["lat"])
            any_hit = _nearest_osm_point(slon, slat, max_km=0.24)
            if any_hit is not None:
                continue  # Already visually sitting on an OSM transmission line

            max_kv = int(sdata.get("max_kv") or 132)
            sname = str(sdata.get("name") or sid)
            match_kvs = (
                {400} if max_kv >= 380 else ({275, 400} if max_kv >= 250 else {132})
            )

            # Case A: passing matching-voltage (or any HV) OSM line within 2.5 km (same side of estuary)
            tap = _nearest_osm_point(
                slon, slat, max_km=2.5, allowed_kvs=match_kvs
            ) or _nearest_osm_point(slon, slat, max_km=2.2)
            if tap is not None and not crosses_major_estuary(
                slon, slat, tap[1], tap[2]
            ):
                d_tap, tx, ty, tkv = tap
                ug_tx_count += 1
                # GSP demand sinks receive power from the passing line; generation/transit sites tap out
                coords_tap = (
                    [[round(tx, 5), round(ty, 5)], [round(slon, 5), round(slat, 5)]]
                    if sdata.get("is_gsp")
                    else [
                        [round(slon, 5), round(slat, 5)],
                        [round(tx, 5), round(ty, 5)],
                    ]
                )
                inferred_features.append(
                    {
                        "type": "Feature",
                        "geometry": {
                            "type": "LineString",
                            "coordinates": coords_tap,
                        },
                        "properties": {
                            "id": f"ug-tx-tap-{sid}",
                            "kind": "underground_tx",
                            "kv": tkv,
                            "site_id": sid,
                            "name": f"{sname} Underground Feeder",
                            "dist_km": round(d_tap, 2),
                            "note": f"Buried {tkv} kV cable tapping nearest OSM line ({d_tap:.1f} km)",
                        },
                    }
                )
                continue

            # Case B: connect via buried ETYS electrical circuit(s) to nearest neighbour (up to 16 km),
            # or fall back to wider passing-line tap (<= 6.5 km) / remote Highland ETYS peer (<= 28 km)
            # so zero ETYS substations remain visually marooned on the map.
            peer_cands: list[tuple[float, int, str, dict[str, Any]]] = []
            seen_peers: set[str] = set()
            for c in sdata.get("circuits") or []:
                pid = str(c.get("peer_site_id") or "")
                if not pid or pid == sid or pid in seen_peers or pid not in sites_by_id:
                    continue
                seen_peers.add(pid)
                pdata = sites_by_id[pid]
                plon, plat = float(pdata["lon"]), float(pdata["lat"])
                d_km = haversine_km(slat, slon, plat, plon)
                if d_km < 0.15:
                    continue
                ckv = int(c.get("kv") or max_kv)
                peer_cands.append((d_km, -ckv, pid, c))

            peer_cands.sort(key=lambda t: (t[0] > 12.0, t[0], t[1]))
            # Prefer a nearby passing OSM line (<= 6.5 km) if closer than the nearest ETYS peer
            wide_tap = _nearest_osm_point(
                slon, slat, max_km=6.5, allowed_kvs=match_kvs
            ) or _nearest_osm_point(slon, slat, max_km=6.0)
            nearest_peer_d = peer_cands[0][0] if peer_cands else 999.0
            if (
                wide_tap is not None
                and wide_tap[0] < min(nearest_peer_d, 6.5)
                and not crosses_major_estuary(slon, slat, wide_tap[1], wide_tap[2])
            ):
                d_tap, tx, ty, tkv = wide_tap
                ug_tx_count += 1
                coords_tap = (
                    [[round(tx, 5), round(ty, 5)], [round(slon, 5), round(slat, 5)]]
                    if sdata.get("is_gsp")
                    else [
                        [round(slon, 5), round(slat, 5)],
                        [round(tx, 5), round(ty, 5)],
                    ]
                )
                inferred_features.append(
                    {
                        "type": "Feature",
                        "geometry": {
                            "type": "LineString",
                            "coordinates": coords_tap,
                        },
                        "properties": {
                            "id": f"ug-tx-tap-{sid}",
                            "kind": "underground_tx",
                            "kv": tkv,
                            "site_id": sid,
                            "name": f"{sname} Underground Feeder",
                            "dist_km": round(d_tap, 2),
                            "note": f"Buried {tkv} kV cable tapping nearest OSM line ({d_tap:.1f} km)",
                        },
                    }
                )
                continue

            added_for_site = 0
            for d_km, _neg_kv, pid, c in peer_cands:
                pdata = sites_by_id[pid]
                plon, plat = float(pdata["lon"]), float(pdata["lat"])
                if d_km > 12.0 and (added_for_site > 0 or d_km > 32.0):
                    continue
                if crosses_major_estuary(slon, slat, plon, plat):
                    continue
                pair_key = (min(sid, pid), max(sid, pid))
                if pair_key in emitted_ug_pairs:
                    added_for_site += 1
                    if added_for_site >= 1:
                        break
                    continue
                emitted_ug_pairs.add(pair_key)
                ckv = int(c.get("kv") or max_kv)
                n_ckt = int(c.get("circuits") or 1)
                pname = str(pdata.get("name") or pid)
                ug_tx_count += 1
                added_for_site += 1
                inferred_features.append(
                    {
                        "type": "Feature",
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [
                                [round(slon, 5), round(slat, 5)],
                                [round(plon, 5), round(plat, 5)],
                            ],
                        },
                        "properties": {
                            "id": f"ug-tx-{sid}-{pid}",
                            "kind": "underground_tx",
                            "kv": ckv,
                            "site_id": sid,
                            "peer_id": pid,
                            "edge_id": c.get("edge_id"),
                            "sign": int(c.get("sign") or 1),
                            "name": f"{sname} ↔ {pname}",
                            "dist_km": round(d_km, 1),
                            "note": f"ETYS {ckv} kV underground/unmapped circuit ({n_ckt}× ckt · buried route not in OSM)",
                        },
                    }
                )
                if added_for_site >= 1:
                    break

        # (b) Marooned GSP diamonds (e.g. Dumbarton/Dalreoch) not already co-located with an ETYS site
        for g in gsps_list:
            gid = str(g["id"])
            glon, glat = float(g["lon"]), float(g["lat"])
            if _nearest_osm_point(glon, glat, max_km=0.24) is not None:
                continue
            # Check if co-located with an ETYS site that already received a buried link
            near_etys = any(
                abs(glat - sy) < 0.003
                and abs(glon - sx) < 0.005
                and haversine_km(glat, glon, sy, sx) <= 0.20
                for _esid, sx, sy in etys_site_coords
            )
            if near_etys:
                continue
            gname = str(g.get("name") or gid)
            # Tap to nearest passing 132 kV (or any HV) OSM line within 6.5 km without crossing an estuary
            tap = (
                _nearest_osm_point(glon, glat, max_km=2.5, allowed_kvs={132})
                or _nearest_osm_point(glon, glat, max_km=6.5, allowed_kvs={132})
                or _nearest_osm_point(glon, glat, max_km=6.5)
            )
            if tap is not None and not crosses_major_estuary(
                glon, glat, tap[1], tap[2]
            ):
                d_tap, tx, ty, tkv = tap
                ug_tx_count += 1
                inferred_features.append(
                    {
                        "type": "Feature",
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [
                                [round(tx, 5), round(ty, 5)],
                                [round(glon, 5), round(glat, 5)],
                            ],
                        },
                        "properties": {
                            "id": f"ug-tx-gsp-{gid}",
                            "kind": "underground_tx",
                            "kv": tkv,
                            "gsp_id": gid,
                            "name": f"{gname} GSP Underground Feeder",
                            "dist_km": round(d_tap, 2),
                            "note": f"Buried {tkv} kV GSP cable tapping nearest OSM line ({d_tap:.1f} km)",
                        },
                    }
                )

        # (c) Marooned onshore 132 kV BSPs (> 0.30 km from any OSM line and not already given an underground cone)
        cone_bsp_ids = {
            f["properties"].get("bsp_id")
            for f in inferred_features
            if f["properties"].get("kind") == "underground_pulse"
        }
        for row in prim_items:
            if len(row) < 10 or row[2] != "bsp":
                continue
            bsp_id, bsp_name, _, _, _, _, gid, _, blat, blon = row[:10]
            if bsp_id in cone_bsp_ids:
                continue
            bn_low = str(bsp_name or "").lower()
            if any(
                tok in bn_low
                for tok in ("offshore", "owf", "osp", "otm", "robin riggs")
            ):
                continue
            if _nearest_osm_point(float(blon), float(blat), max_km=0.30) is not None:
                continue
            # Prefer tapping a nearby passing 132 kV line (<= 5.5 km), else link from parent GSP (<= 14 km)
            tap_b = _nearest_osm_point(
                float(blon), float(blat), max_km=5.5, allowed_kvs={132}
            )
            if tap_b is not None and not crosses_major_estuary(
                float(blon), float(blat), tap_b[1], tap_b[2]
            ):
                d_tap, tx, ty, tkv = tap_b
                ug_tx_count += 1
                inferred_features.append(
                    {
                        "type": "Feature",
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [
                                [round(tx, 5), round(ty, 5)],
                                [round(float(blon), 5), round(float(blat), 5)],
                            ],
                        },
                        "properties": {
                            "id": f"ug-tx-bsp-{bsp_id}",
                            "kind": "underground_tx",
                            "kv": 132,
                            "gsp_id": gid or "",
                            "name": f"{bsp_name} 132 kV Underground Feeder",
                            "dist_km": round(d_tap, 2),
                            "note": f"Buried 132 kV BSP cable tapping passing 132 kV circuit ({d_tap:.1f} km)",
                        },
                    }
                )
                continue
            if gid and gid in gsp_by_id:
                parent = gsp_by_id[gid]
                glat, glon = float(parent["lat"]), float(parent["lon"])
                d_gsp = haversine_km(glat, glon, float(blat), float(blon))
                if 0.30 < d_gsp <= 14.0 and not crosses_major_estuary(
                    glon, glat, float(blon), float(blat)
                ):
                    ug_tx_count += 1
                    inferred_features.append(
                        {
                            "type": "Feature",
                            "geometry": {
                                "type": "LineString",
                                "coordinates": [
                                    [round(glon, 5), round(glat, 5)],
                                    [round(float(blon), 5), round(float(blat), 5)],
                                ],
                            },
                            "properties": {
                                "id": f"ug-tx-bsp-{bsp_id}",
                                "kind": "underground_tx",
                                "kv": 132,
                                "gsp_id": gid,
                                "name": f"{parent['name']} → {bsp_name} (132 kV Cable)",
                                "dist_km": round(d_gsp, 2),
                                "note": f"Buried 132 kV BSP feeder from {parent['name']} GSP ({d_gsp:.1f} km)",
                            },
                        }
                    )

    inferred_geojson = {
        "type": "FeatureCollection",
        "generated_utc": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stats": {
            "healed_bridges": len(healed_bridges),
            "traced_132kv_nodes": traced_node_count,
            "traced_substations": prim_traced_count,
            "reassigned_substations": prim_reassigned_count,
            "underground_bsp_cones": underground_bsp_count,
            "underground_tx_feeders": ug_tx_count,
            "estuary_gsp_fixes": estuary_gsp_fixes,
        },
        "features": inferred_features,
    }
    SUBTX_INFERRED_OUT.write_text(
        json.dumps(inferred_geojson, separators=(",", ":")), encoding="utf-8"
    )

    print(
        f"  132 kV healing & wire trace: healed {len(healed_bridges)} tiny gaps | "
        f"traced {traced_node_count}/{n_gnodes} nodes from GSPs | "
        f"wire-traced {prim_traced_count}/{len(prim_items)} BSPs/Primaries ({prim_reassigned_count} switched from crow-flies GSP to true wired GSP!)"
    )
    print(
        f"  132 kV flows: {subtx_etys_hits} ETYS DC + {subtx_traced_hits} wire-traced + {subtx_radial_hits} radial fallback | "
        f"{underground_bsp_count} underground urban BSP cones + {ug_tx_count} buried ETYS/GSP feeders ({SUBTX_INFERRED_OUT.stat().st_size / 1024:.1f} KB)"
    )
    return subtx_segments, inferred_geojson


def build_etys_assets() -> dict[str, Any]:
    """Load `data/etys/*`, audit GSPs, build `etys_substations.json` and `flow_model.json`."""
    print("Building 688-bus ETYS substation registry and DC power-flow model...")
    for req in (
        COORDS_CSV,
        FES_GSP_CSV,
        GROUP_CONN_JSON,
        WITHIN_CONN_JSON,
        GSPS_PATH,
        STATIONS_PATH,
        GRID_LINES_PATH,
    ):
        if not req.exists():
            raise RuntimeError(f"Missing required input file: {req}")

    overrides_raw = (
        json.loads(OVERRIDES_JSON.read_text(encoding="utf-8"))
        if OVERRIDES_JSON.exists()
        else {}
    )
    coord_overrides: dict[str, dict[str, Any]] = overrides_raw.get("overrides") or {}
    osm_aligned_raw = (
        json.loads(OSM_ALIGNED_JSON.read_text(encoding="utf-8"))
        if OSM_ALIGNED_JSON.exists()
        else {}
    )
    osm_aligned: dict[str, dict[str, Any]] = osm_aligned_raw.get("aligned") or {}

    # 1. Load FES Minor FLOP mapping per GSP ID
    fes_meta: dict[str, dict[str, Any]] = {}
    for row in csv.reader(_read_text_flexible(FES_GSP_CSV).splitlines()):
        if not row or row[0].strip() == "GSP ID":
            continue
        gid = row[0].strip()
        fes_meta[gid] = {
            "gsp_group": row[1].strip() if len(row) > 1 else "",
            "minor_flop": row[2].strip() if len(row) > 2 else "",
            "name": row[3].strip() if len(row) > 3 else "",
        }

    # 2. Load raw coordinates.csv + apply audited overrides
    node_coords: dict[str, dict[str, Any]] = {}
    for row in csv.reader(_read_text_flexible(COORDS_CSV).splitlines()):
        if not row or row[0].strip() == "GSP ID":
            continue
        gid = row[0].strip()
        raw_name = row[1].strip() if len(row) > 1 else ""
        note = row[4].strip() if len(row) > 4 else ""
        lat_s = row[2].strip() if len(row) > 2 else ""
        lon_s = row[3].strip() if len(row) > 3 else ""
        if gid in coord_overrides:
            ov = coord_overrides[gid]
            node_coords[gid] = {
                "lat": float(ov["lat"]),
                "lon": float(ov["lon"]),
                "name": ov.get("name") or clean_substation_name(raw_name, gid),
                "note": note or "override",
            }
            continue
        if gid in osm_aligned:
            al = osm_aligned[gid]
            node_coords[gid] = {
                "lat": float(al["lat"]),
                "lon": float(al["lon"]),
                "name": clean_substation_name(raw_name, gid),
                "note": note or f"osm_{al.get('method', 'aligned')}",
            }
            continue
        try:
            lat, lon = float(lat_s), float(lon_s)
        except ValueError:
            continue
        if -12.0 <= lon <= 4.0 and 49.0 <= lat <= 61.5:
            node_coords[gid] = {
                "lat": lat,
                "lon": lon,
                "name": clean_substation_name(raw_name, gid),
                "note": note,
            }

    # Add any override-only nodes not present or blank in CSV
    for gid, ov in coord_overrides.items():
        if gid not in node_coords:
            node_coords[gid] = {
                "lat": float(ov["lat"]),
                "lon": float(ov["lon"]),
                "name": ov.get("name") or gid,
                "note": "override",
            }

    # Ensure Kergord Converter Station (Shetland HVDC terminal) exists in the topology
    if "KERG_HVDC" not in node_coords:
        node_coords["KERG_HVDC"] = {
            "lat": 60.270,
            "lon": -1.295,
            "name": "Kergord HVDC (Shetland)",
            "note": "shetland_hvdc",
        }

    # 3. Load ETYS transmission circuits (`group_connections` + `within_group_connections`)
    group_conns: dict[str, list[list[str]]] = json.loads(
        GROUP_CONN_JSON.read_text(encoding="utf-8-sig")
    )
    within_conns: dict[str, list[list[str]]] = json.loads(
        WITHIN_CONN_JSON.read_text(encoding="utf-8-sig")
    )

    # Infer Minor FLOP for every ETYS bus from within_group + group_connections + FES
    bus_flops: dict[str, collections.Counter[str]] = collections.defaultdict(
        collections.Counter
    )
    for gid, meta in fes_meta.items():
        if meta["minor_flop"]:
            bus_flops[gid][meta["minor_flop"]] += 10
    for flop, pairs in within_conns.items():
        f_clean = flop.strip()
        for a, b in pairs:
            bus_flops[a.strip()][f_clean] += 2
            bus_flops[b.strip()][f_clean] += 2
    for flop_pair, pairs in group_conns.items():
        parts = [p.strip() for p in flop_pair.split(",")]
        if len(parts) == 2:
            for a, b in pairs:
                bus_flops[a.strip()][parts[0]] += 1
                bus_flops[b.strip()][parts[1]] += 1

    # Aggregate parallel circuits per unordered node pair
    raw_corridors: dict[tuple[str, str], dict[str, Any]] = {}
    all_topo_nodes: set[str] = set()

    def add_circuit(a_raw: str, b_raw: str, inter_flop: bool, flop_pair: str) -> None:
        a, b = a_raw.strip(), b_raw.strip()
        if not a or not b or a == b:
            return
        if a not in node_coords or b not in node_coords:
            return
        all_topo_nodes.add(a)
        all_topo_nodes.add(b)
        if a < b:
            u, v = a, b
            oriented_pair = flop_pair
        else:
            u, v = b, a
            if inter_flop and "–" in flop_pair:
                p_parts = [p.strip() for p in flop_pair.split("–", 1)]
                oriented_pair = (
                    f"{p_parts[1]}–{p_parts[0]}" if len(p_parts) == 2 else flop_pair
                )
            else:
                oriented_pair = flop_pair
        key = (u, v)
        entry = raw_corridors.get(key)
        if entry is None:
            raw_corridors[key] = {
                "u_id": u,
                "v_id": v,
                "circuits": 1,
                "inter_flop": inter_flop,
                "flop_pair": oriented_pair if inter_flop else "",
            }
        else:
            entry["circuits"] += 1
            if inter_flop and not entry["inter_flop"]:
                entry["inter_flop"] = True
                entry["flop_pair"] = oriented_pair

    for flop_pair, pairs in group_conns.items():
        parts = [p.strip() for p in flop_pair.split(",")]
        norm_pair = f"{parts[0]}–{parts[1]}" if len(parts) == 2 else flop_pair.strip()
        for a, b in pairs:
            add_circuit(a, b, True, norm_pair)

    # Filter known upstream PyPSA/ETYS bus-code collision: ("BROA_P", "DUBE1") in T1
    # mistakenly links Broadford (Skye) 186 km across the Highlands to Dunbeath (Caithness, T5).
    IGNORED_ETYS_PAIRS = {
        ("BROA_P", "DUBE1"),
    }

    for flop, pairs in within_conns.items():
        for a, b in pairs:
            pair_key = tuple(sorted((a.strip(), b.strip())))
            if pair_key in IGNORED_ETYS_PAIRS:
                continue
            add_circuit(a, b, False, flop.strip())

    # Include Shetland HVDC terminal bus in topology
    all_topo_nodes.add("KERG_HVDC")
    bus_flops["KERG_HVDC"]["T1"] += 10

    # 4. Audit and enrich `site/static/gsps.json`
    gsps_payload = json.loads(GSPS_PATH.read_text(encoding="utf-8"))
    gsps_list: list[dict[str, Any]] = gsps_payload.get("gsps") or []
    updated_gsp_coords = 0
    for g in gsps_list:
        gid = g["id"]
        if gid in node_coords:
            nc = node_coords[gid]
            dist = haversine_km(g["lat"], g["lon"], nc["lat"], nc["lon"])
            if dist > 0.005:
                g["lat"] = round(nc["lat"], 6)
                g["lon"] = round(nc["lon"], 6)
                updated_gsp_coords += 1
        flop = fes_meta.get(gid, {}).get("minor_flop") or (
            bus_flops[gid].most_common(1)[0][0] if bus_flops.get(gid) else ""
        )
        if flop:
            g["minor_flop"] = flop
        if gid in all_topo_nodes:
            g["etys_bus_id"] = gid

    # Lookup for assigning DNO region ID to every ETYS substation
    gsp_by_id = {g["id"]: g for g in gsps_list}
    gsp_dno_points = [
        (g["lat"], g["lon"], g["dno_region_id"])
        for g in gsps_list
        if g.get("dno_region_id") is not None
    ]

    def nearest_dno_id(lat: float, lon: float) -> int | None:
        best_id = None
        best_d = 1e9
        for glat, glon, rid in gsp_dno_points:
            d = (lat - glat) ** 2 + ((lon - glon) * 0.62) ** 2
            if d < best_d:
                best_d = d
                best_id = rid
        return best_id

    # 5. Build indexed bus list (688 ETYS buses)
    sorted_bus_ids = sorted(all_topo_nodes)
    bus_id_to_idx = {bid: i for i, bid in enumerate(sorted_bus_ids)}

    # Build raw AC line adjacency BEFORE SGTs to infer true component voltage tiers!
    # (In ETYS, raw AC lines form distinct voltage-level rings: the largest ~321-node
    # component is the 400 kV supergrid, while smaller rings are 275 kV / 132 kV.)
    adj_tmp: dict[str, list[str]] = collections.defaultdict(list)
    for u, v in raw_corridors:
        adj_tmp[u].append(v)
        adj_tmp[v].append(u)

    bus_kv: dict[str, int] = {}
    has_explicit_kv: set[str] = set()
    for bid in sorted_bus_ids:
        clean_id = bid.strip().upper().rstrip("-")
        bus_kv[bid] = infer_bus_voltage_kv(bid, node_coords[bid]["name"])
        # Lock ONLY true ETYS voltage-coded busbar IDs (5-char STEM+4/2/1, _P, 132, _6, _3).
        # Do NOT lock FES GSP IDs like DRAX_1 ("Drax 132kV"), SELL_1, CANTN1 (6-char),
        # or CONQA1 (6-char): in MASCOPF these are 400/275 kV Supergrid substations whose
        # FES label references the GSP secondary winding.
        if (
            re.match(r"^[A-Z]{4}[421]$", clean_id) is not None
            or clean_id.endswith(("_6", "_3", "_P", "132"))
            or clean_id == "KERG_HVDC"
        ):
            has_explicit_kv.add(bid)

    # Propagate transmission voltage outward from explicit ETYS busbars across
    # non-same-site AC transmission corridors (skipping intra-site SGT links so 400 kV
    # never bleeds into 275/132 kV switchyards at the same site). Only already-resolved
    # buses may vote so unvisited FES `_1` placeholders never vote 132 against a 400 kV wave.
    resolved: set[str] = set(has_explicit_kv)
    for _pass in range(20):
        updates: dict[str, int] = {}
        for bid in sorted_bus_ids:
            if bid in has_explicit_kv:
                continue
            bid_stem = site_stem(bid)
            nb_votes: collections.Counter[int] = collections.Counter()
            for nb in adj_tmp[bid]:
                if site_stem(nb) == bid_stem:
                    continue
                if nb in resolved:
                    nb_kv = bus_kv[nb]
                    if nb_kv in (400, 275, 132):
                        nb_votes[nb_kv] += 2 if nb in has_explicit_kv else 1
            if nb_votes:
                best_kv = max(nb_votes.items(), key=lambda kv_c: (kv_c[1], kv_c[0]))[0]
                if bid not in resolved or bus_kv[bid] != best_kv:
                    updates[bid] = best_kv
        if not updates:
            break
        for bid, new_kv in updates.items():
            bus_kv[bid] = new_kv
            resolved.add(bid)

    # Inline transmission node sanity check: if a node (e.g. SEAB1 between MELK4 & WHSO4)
    # sits inline between >=2 external AC buses that ALL share a single higher voltage tier,
    # promote it to that tier so a 400 kV corridor isn't choked down to 132 kV.
    for bid in sorted_bus_ids:
        if bus_kv[bid] in (66, 33, 22) or bid == "KERG_HVDC":
            continue
        bid_stem = site_stem(bid)
        ext_kvs = [bus_kv[nb] for nb in adj_tmp[bid] if site_stem(nb) != bid_stem]
        if len(ext_kvs) >= 2 and len(set(ext_kvs)) == 1 and ext_kvs[0] > bus_kv[bid]:
            bus_kv[bid] = ext_kvs[0]

    # 6. Group co-located voltage busbars into physical Transmission Substation Sites
    # Two buses belong to the same physical substation site if:
    #   - Same 4-char ETYS site stem AND within 4.0 km, OR
    #   - Physical distance < 0.45 km
    parent = {bid: bid for bid in sorted_bus_ids}

    def find(x: str) -> str:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: str, b: str) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    by_stem: dict[str, list[str]] = collections.defaultdict(list)
    for bid in sorted_bus_ids:
        st = site_stem(bid)
        if not st.startswith("G_EXTRA"):
            by_stem[st].append(bid)

    sgt_pairs: set[tuple[str, str]] = set()
    for st, members in by_stem.items():
        if len(members) > 1:
            for i in range(len(members)):
                for j in range(i + 1, len(members)):
                    a, b = members[i], members[j]
                    d = haversine_km(
                        node_coords[a]["lat"],
                        node_coords[a]["lon"],
                        node_coords[b]["lat"],
                        node_coords[b]["lon"],
                    )
                    if d < 2.5:
                        union(a, b)
                        sgt_pairs.add((a, b) if a < b else (b, a))

    for i, a in enumerate(sorted_bus_ids):
        la, loa = node_coords[a]["lat"], node_coords[a]["lon"]
        for j in range(i + 1, len(sorted_bus_ids)):
            b = sorted_bus_ids[j]
            if (
                abs(la - node_coords[b]["lat"]) > 0.01
                or abs(loa - node_coords[b]["lon"]) > 0.02
            ):
                continue
            d = haversine_km(la, loa, node_coords[b]["lat"], node_coords[b]["lon"])
            if d < 0.45:
                union(a, b)
                sgt_pairs.add((a, b) if a < b else (b, a))

    # Assemble physical site clusters
    site_groups: dict[str, list[str]] = collections.defaultdict(list)
    for bid in sorted_bus_ids:
        site_groups[find(bid)].append(bid)

    bus_to_site_id: dict[str, str] = {}
    sites_by_id: dict[str, dict[str, Any]] = {}
    for root, members in sorted(site_groups.items()):
        # Choose primary bus ID: prefer non-windfarm/converter main substation, highest voltage, highest degree
        def _primary_rank(b: str) -> tuple[int, int, int, int, str]:
            nm_l = node_coords[b]["name"].lower()
            is_spur = (
                1
                if any(k in nm_l for k in ("wind", "convert", "border", "tee", "farm"))
                else 0
            )
            return (is_spur, -bus_kv[b], -len(adj_tmp[b]), len(b), b)

        members.sort(key=_primary_rank)
        site_id = members[0]
        for m in members:
            bus_to_site_id[m] = site_id

        # Pick best display name (prefer mixed-case FES name, avoid border/extra suffix)
        best_name = node_coords[site_id]["name"]
        for m in members:
            cand = node_coords[m]["name"]
            if cand and "Border" not in cand and len(cand) >= 3:
                if any(ch.islower() for ch in cand) and not any(
                    ch.islower() for ch in best_name
                ):
                    best_name = cand
                    break
        # Strip voltage suffixes like " 132kV" / " 66kV" when a multi-voltage site merges them
        if len(members) > 1:
            stripped = re.sub(
                r"\s+(400|275|132|66|33|22)\s*kV$", "", best_name, flags=re.IGNORECASE
            ).strip()
            if stripped:
                best_name = stripped

        lat_avg = round(sum(node_coords[m]["lat"] for m in members) / len(members), 5)
        lon_avg = round(sum(node_coords[m]["lon"] for m in members) / len(members), 5)
        voltages = sorted({bus_kv[m] for m in members}, reverse=True)
        flop_counter: collections.Counter[str] = collections.Counter()
        for m in members:
            flop_counter.update(bus_flops.get(m, {}))
        minor_flop = flop_counter.most_common(1)[0][0] if flop_counter else ""

        matched_gsps = [m for m in members if m in gsp_by_id]
        # Also detect any GSP physically co-located within 120 m (prevents stacked GSP+ETYS icons
        # and ensures co-located GSPs like GLAG_P + LYND_P both receive etys_site_id linkage).
        for g in gsps_list:
            if g["id"] in matched_gsps:
                continue
            if (
                abs(lat_avg - float(g["lat"])) < 0.002
                and abs(lon_avg - float(g["lon"])) < 0.0035
                and haversine_km(lat_avg, lon_avg, float(g["lat"]), float(g["lon"]))
                <= 0.12
            ):
                matched_gsps.append(g["id"])
                if not g.get("etys_site_id"):
                    g["etys_site_id"] = site_id
                if not g.get("etys_bus_id"):
                    g["etys_bus_id"] = members[0]
                if minor_flop and not g.get("minor_flop"):
                    g["minor_flop"] = minor_flop
        dno_id = (
            gsp_by_id[matched_gsps[0]].get("dno_region_id")
            if matched_gsps
            else nearest_dno_id(lat_avg, lon_avg)
        )

        sites_by_id[site_id] = {
            "id": site_id,
            "name": best_name,
            "bus_ids": members,
            "bus_indices": [bus_id_to_idx[m] for m in members],
            "voltages": voltages,
            "max_kv": voltages[0],
            "minor_flop": minor_flop,
            "dno_region_id": dno_id,
            "gsp_ids": matched_gsps,
            "is_gsp": len(matched_gsps) > 0,
            "lat": lat_avg,
            "lon": lon_avg,
            "circuits": [],
        }

    # Tag `etys_site_id` back onto gsps.json so frontend can unify GSP + ETYS drawers!
    for g in gsps_list:
        ebid = g.get("etys_bus_id")
        if ebid and ebid in bus_to_site_id:
            g["etys_site_id"] = bus_to_site_id[ebid]

    # 7. Build electrical edge list for the DC solver
    compact_edges: list[dict[str, Any]] = []
    real_edge_lookup: list[dict[str, Any]] = []

    for (u_id, v_id), meta in sorted(raw_corridors.items()):
        u_idx = bus_id_to_idx[u_id]
        v_idx = bus_id_to_idx[v_id]
        dist_km = max(
            5.0,
            haversine_km(
                node_coords[u_id]["lat"],
                node_coords[u_id]["lon"],
                node_coords[v_id]["lat"],
                node_coords[v_id]["lon"],
            ),
        )
        kv = min(bus_kv[u_id], bus_kv[v_id])
        k_v = KV_SUSCEPTANCE_FACTOR.get(kv, 0.15)
        n_ckt = int(meta["circuits"])
        # Normalized susceptance (degrees-compatible scaling with existing solver)
        b_val = round(n_ckt * k_v * (100.0 / dist_km), 4)
        cap_mw = int(KV_THERMAL_CAP_MW.get(kv, 160) * n_ckt)

        u_site = bus_to_site_id[u_id]
        v_site = bus_to_site_id[v_id]
        eid = len(compact_edges)
        edge_obj = {
            "id": eid,
            "u": u_idx,
            "v": v_idx,
            "b": b_val,
            "kv": kv,
            "circuits": n_ckt,
            "cap_mw": cap_mw,
            "name": f"{sites_by_id[u_site]['name']} – {sites_by_id[v_site]['name']}",
            "u_id": u_id,
            "v_id": v_id,
            "u_site": u_site,
            "v_site": v_site,
            "virtual": False,
            "sgt": False,
            "hvdc": False,
            "inter_flop": bool(meta["inter_flop"]),
            "flop_pair": meta["flop_pair"],
            "dist_km": round(dist_km, 1),
        }
        compact_edges.append(edge_obj)
        real_edge_lookup.append(edge_obj)

        # Register on both endpoint physical sites (skip intra-site bus couplers)
        if u_site != v_site:
            sites_by_id[u_site]["circuits"].append(
                {
                    "edge_id": eid,
                    "peer_site_id": v_site,
                    "peer_name": sites_by_id[v_site]["name"],
                    "kv": kv,
                    "circuits": n_ckt,
                    "cap_mw": cap_mw,
                    "sign": 1,
                    "inter_flop": bool(meta["inter_flop"]),
                    "flop_pair": meta["flop_pair"],
                    "hvdc": False,
                }
            )
            sites_by_id[v_site]["circuits"].append(
                {
                    "edge_id": eid,
                    "peer_site_id": u_site,
                    "peer_name": sites_by_id[u_site]["name"],
                    "kv": kv,
                    "circuits": n_ckt,
                    "cap_mw": cap_mw,
                    "sign": -1,
                    "inter_flop": bool(meta["inter_flop"]),
                    "flop_pair": meta["flop_pair"],
                    "hvdc": False,
                }
            )

    # Add domestic HVDC bootstraps (Western Link & Caithness–Moray)
    hvdc_edge_ids: list[
        tuple[re.Pattern[str], int, tuple[float, float], tuple[float, float]]
    ] = []
    for hspec in DOMESTIC_HVDC_LINKS:
        u_id = next((c for c in hspec["u_candidates"] if c in bus_id_to_idx), None)
        v_id = next((c for c in hspec["v_candidates"] if c in bus_id_to_idx), None)
        if not u_id or not v_id:
            continue
        eid = len(compact_edges)
        u_site, v_site = bus_to_site_id[u_id], bus_to_site_id[v_id]
        dist_km = round(
            haversine_km(
                node_coords[u_id]["lat"],
                node_coords[u_id]["lon"],
                node_coords[v_id]["lat"],
                node_coords[v_id]["lon"],
            ),
            1,
        )
        edge_obj = {
            "id": eid,
            "u": bus_id_to_idx[u_id],
            "v": bus_id_to_idx[v_id],
            "b": hspec["b_val"],
            "kv": hspec["kv"],
            "circuits": 1,
            "cap_mw": hspec["cap_mw"],
            "name": hspec["name"],
            "u_id": u_id,
            "v_id": v_id,
            "u_site": u_site,
            "v_site": v_site,
            "virtual": False,
            "sgt": False,
            "hvdc": True,
            "inter_flop": True,
            "flop_pair": f"{sites_by_id[u_site]['minor_flop']}–{sites_by_id[v_site]['minor_flop']}",
            "dist_km": dist_km,
        }
        compact_edges.append(edge_obj)
        hvdc_edge_ids.append(
            (
                hspec["pattern"],
                eid,
                (node_coords[u_id]["lon"], node_coords[u_id]["lat"]),
                (node_coords[v_id]["lon"], node_coords[v_id]["lat"]),
            )
        )
        sites_by_id[u_site]["circuits"].append(
            {
                "edge_id": eid,
                "peer_site_id": v_site,
                "peer_name": sites_by_id[v_site]["name"],
                "kv": hspec["kv"],
                "circuits": 1,
                "cap_mw": hspec["cap_mw"],
                "sign": 1,
                "inter_flop": True,
                "flop_pair": edge_obj["flop_pair"],
                "hvdc": True,
            }
        )
        sites_by_id[v_site]["circuits"].append(
            {
                "edge_id": eid,
                "peer_site_id": u_site,
                "peer_name": sites_by_id[u_site]["name"],
                "kv": hspec["kv"],
                "circuits": 1,
                "cap_mw": hspec["cap_mw"],
                "sign": -1,
                "inter_flop": True,
                "flop_pair": edge_obj["flop_pair"],
                "hvdc": True,
            }
        )

    # Add Supergrid Transformer (SGT) busbar couplers between co-located voltage tiers
    existing_pairs = {(min(e["u"], e["v"]), max(e["u"], e["v"])) for e in compact_edges}
    sgt_count = 0
    for a, b in sorted(sgt_pairs):
        if bus_to_site_id[a] != bus_to_site_id[b]:
            continue
        u_idx, v_idx = bus_id_to_idx[a], bus_id_to_idx[b]
        if u_idx > v_idx:
            u_idx, v_idx = v_idx, u_idx
        if (u_idx, v_idx) in existing_pairs:
            continue
        existing_pairs.add((u_idx, v_idx))
        eid = len(compact_edges)
        compact_edges.append(
            {
                "id": eid,
                "u": u_idx,
                "v": v_idx,
                "b": 25.0,  # Low-impedance in-substation SGT coupling
                "kv": max(bus_kv[a], bus_kv[b]),
                "circuits": 2,
                "cap_mw": 1000,
                "name": f"{node_coords[a]['name']} SGT",
                "u_id": a,
                "v_id": b,
                "u_site": bus_to_site_id[a],
                "v_site": bus_to_site_id[b],
                "virtual": True,
                "sgt": True,
                "hvdc": False,
                "inter_flop": False,
                "flop_pair": "",
                "dist_km": 0.0,
            }
        )
        sgt_count += 1

    # Verify full 1-component graph connectivity
    n_buses = len(sorted_bus_ids)
    g_adj: list[list[int]] = [[] for _ in range(n_buses)]
    for e in compact_edges:
        g_adj[e["u"]].append(e["v"])
        g_adj[e["v"]].append(e["u"])
    seen_b = [False] * n_buses
    comp_sizes = []
    for i in range(n_buses):
        if seen_b[i]:
            continue
        stack = [i]
        seen_b[i] = True
        sz = 0
        while stack:
            cur = stack.pop()
            sz += 1
            for nb in g_adj[cur]:
                if not seen_b[nb]:
                    seen_b[nb] = True
                    stack.append(nb)
        comp_sizes.append(sz)
    comp_sizes.sort(reverse=True)
    print(
        f"  ETYS graph: {n_buses} buses, {len(real_edge_lookup)} AC corridors ({sum(e['circuits'] for e in real_edge_lookup)} circuits), {len(hvdc_edge_ids)} HVDC links, {sgt_count} SGT couplers -> {len(comp_sizes)} component(s): {comp_sizes}"
    )

    # 8. Build compact bus array `[lon, lat, bus_id, kv, site_id]`
    compact_buses = [
        [
            round(node_coords[bid]["lon"], 5),
            round(node_coords[bid]["lat"], 5),
            bid,
            bus_kv[bid],
            bus_to_site_id[bid],
        ]
        for bid in sorted_bus_ids
    ]

    # 9. Exact nodal attachments (`slack_bus`, `gsp_bus`, `station_bus`, `ic_bus`)
    def nearest_bus(
        lon: float,
        lat: float,
        prefer_min_kv: int = 0,
        prefer_max_kv: int = 0,
    ) -> int:
        best_i = 0
        best_score = 1e12
        for i, b in enumerate(compact_buses):
            d = math.hypot((lon - b[0]) * 0.62, lat - b[1])
            b_kv = int(b[3])
            if prefer_max_kv > 0:
                if b_kv <= prefer_max_kv:
                    penalty = 1.0
                elif b_kv <= 275:
                    penalty = 1.65
                else:
                    penalty = 2.35
            else:
                penalty = 1.0 if b_kv >= prefer_min_kv else 1.45
            score = d * penalty
            if score < best_score:
                best_score = score
                best_i = i
        return best_i

    slack_bus = bus_id_to_idx.get("RATS4", nearest_bus(-1.25, 52.85, 400))

    # GSP -> exact ETYS bus ID match (331/338), nearest fallback for remaining 7
    gsp_bus: dict[str, int] = {}
    exact_gsp_hits = 0
    for g in gsps_list:
        gid = g["id"]
        if gid in bus_id_to_idx:
            gsp_bus[gid] = bus_id_to_idx[gid]
            exact_gsp_hits += 1
        else:
            gsp_bus[gid] = nearest_bus(g["lon"], g["lat"])

    # Power stations -> exact official offshore/transmission landfalls first, then 4-char BMU stem
    # match within 15 km, then harmonize with visual station_spurs.geojson so 100% of stations
    # inject into the exact same ETYS substation shown on the map and in Spotlight.
    STATION_EXACT_BUS: dict[str, tuple[str, ...]] = {
        "dogger-bank-a": ("CREB4",),
        "dogger-bank-b": ("CREB4",),
        "hornsea": ("KILL4", "SHBA4"),
        "hornsea-two": ("KILL4", "SHBA4"),
        "lincs-offshore-wind-farm": ("WALP_1",),
        "hunterston-generator": ("HUNE4", "HUER4-"),
        "crauchan": ("CRUA2",),
        "viking-wind-farm": ("KERG_HVDC",),
    }

    # Build early lookup of site_id -> bus_indices for synchronizing station_bus with station_spurs
    site_buses_early: dict[str, list[int]] = {
        sid: sdata["bus_indices"] for sid, sdata in sites_by_id.items()
    }

    # Build optional lookup from harmonized station_spurs.geojson -> ETYS site_id
    spur_etys_by_station: dict[str, str] = {}
    spurs_path = STATIC_DIR / "station_spurs.geojson"
    if spurs_path.exists():
        try:
            spurs_geo = json.loads(spurs_path.read_text(encoding="utf-8"))
            gsp_to_etys = {
                g["id"]: g.get("etys_site_id")
                for g in gsps_list
                if g.get("id") and g.get("etys_site_id")
            }
            prim_to_gsp: dict[str, str] = {}
            if PRIMARY_SUBS_PATH.exists():
                prim_doc = json.loads(PRIMARY_SUBS_PATH.read_text(encoding="utf-8"))
                for row in prim_doc.get("items") or []:
                    if len(row) >= 7 and row[6]:
                        prim_to_gsp[str(row[0])] = str(row[6])
            for feat in spurs_geo.get("features") or []:
                p = feat.get("properties") or {}
                sid = str(p.get("station_id") or "")
                tid = str(p.get("target_id") or "")
                tkind = str(p.get("target_kind") or "")
                if not sid or not tid:
                    continue
                if tkind == "etys" and tid in site_buses_early:
                    spur_etys_by_station[sid] = tid
                elif tkind == "gsp":
                    esid = gsp_to_etys.get(tid)
                    if esid and esid in site_buses_early:
                        spur_etys_by_station[sid] = esid
                elif tkind == "bsp":
                    gid = prim_to_gsp.get(tid)
                    esid = gsp_to_etys.get(gid or "")
                    if esid and esid in site_buses_early:
                        spur_etys_by_station[sid] = esid
        except Exception:
            spur_etys_by_station = {}

    def pick_bus_in_site(site_id: str, pref_kv_val: int) -> int | None:
        b_list = site_buses_early.get(site_id)
        if not b_list:
            return None
        return min(
            b_list,
            key=lambda bi: (abs(int(compact_buses[bi][3]) - pref_kv_val), bi),
        )

    stations_reg = json.loads(STATIONS_PATH.read_text(encoding="utf-8"))
    station_bus: dict[str, int] = {}
    exact_station_hits = 0
    for st_id, st in (stations_reg.get("stations") or {}).items():
        lat, lon = float(st["lat"]), float(st["lon"])
        cap = float(st.get("capacity_mw") or 0.0)
        pref_kv = 400 if cap >= 400 else (275 if cap >= 150 else 132)
        matched_idx = None

        # 1. Explicit verified GB landfall / transmission connection bus
        if st_id in STATION_EXACT_BUS:
            matched_idx = next(
                (
                    bus_id_to_idx[c]
                    for c in STATION_EXACT_BUS[st_id]
                    if c in bus_id_to_idx
                ),
                None,
            )

        # 2. Exact 4-char BMU stem -> ETYS node match within 15 km
        if matched_idx is None:
            all_bmus = list(st.get("bmus") or []) + list(st.get("ngc_bmus") or [])
            best_match_score: tuple[int, float] | None = None
            for bmu in all_bmus:
                stem = re.sub(r"^(?:[A-Z]_|2__|V__)", "", str(bmu).upper())[:4]
                cands = by_stem.get(stem) or []
                for c in cands:
                    d_km = haversine_km(
                        lat, lon, node_coords[c]["lat"], node_coords[c]["lon"]
                    )
                    if d_km <= 15.0:
                        kv_diff = abs(bus_kv[c] - pref_kv)
                        cand_score = (kv_diff, d_km)
                        if best_match_score is None or cand_score < best_match_score:
                            best_match_score = cand_score
                            matched_idx = bus_id_to_idx[c]

        # 3. Sync with visual station_spurs.geojson target ETYS site when non-exact
        if matched_idx is None and st_id in spur_etys_by_station:
            matched_idx = pick_bus_in_site(spur_etys_by_station[st_id], pref_kv)

        if matched_idx is not None:
            station_bus[st_id] = matched_idx
            exact_station_hits += 1
        elif 0.0 < cap < 50.0:
            # Voltage sanity: small generators (< 50 MW) strongly prefer <= 132 kV buses
            station_bus[st_id] = nearest_bus(lon, lat, prefer_max_kv=132)
        elif 50.0 <= cap < 150.0:
            # Medium generators (50-150 MW) prefer <= 275 kV buses over 400 kV switching yards
            station_bus[st_id] = nearest_bus(lon, lat, prefer_max_kv=275)
        else:
            station_bus[st_id] = nearest_bus(lon, lat, pref_kv)

    # Interconnectors -> exact ETYS landfall substation
    ic_landfall_fallback = {
        "INTFR": (1.03, 51.10),
        "INTIFA2": (-1.21, 50.81),
        "INTELEC": (1.13, 51.09),
        "INTNED": (0.71, 51.44),
        "INTNEM": (1.35, 51.31),
        "INTNSL": (-1.53, 55.14),
        "INTVKL": (-0.19, 52.94),
        "INTIRL": (-4.97, 55.07),
        "INTEW": (-3.03, 53.23),
        "INTGRNL": (-5.00, 51.68),
    }
    ic_bus: dict[str, int] = {}
    for code, cands in IC_EXACT_BUS.items():
        idx = next((bus_id_to_idx[c] for c in cands if c in bus_id_to_idx), None)
        if idx is None:
            lon, lat = ic_landfall_fallback[code]
            idx = nearest_bus(lon, lat, 275)
        ic_bus[code] = idx

    # 10. Project every OSM `grid_lines.geojson` 400 kV / 275 kV / domestic HVDC part onto solved ETYS edges
    grid_geo = json.loads(GRID_LINES_PATH.read_text(encoding="utf-8"))
    # Precompute geometry vectors for all real non-HVDC ETYS corridors
    etys_geom: list[
        tuple[int, int, float, float, float, float, float, float, float]
    ] = []
    for e in real_edge_lookup:
        bu = compact_buses[e["u"]]
        bv = compact_buses[e["v"]]
        ux, uy = bu[0], bu[1]
        vx, vy = bv[0], bv[1]
        dx, dy = (vx - ux) * 0.62, (vy - uy)
        norm = math.hypot(dx, dy)
        if norm < 1e-6:
            continue
        etys_geom.append((e["id"], e["kv"], ux, uy, vx, vy, dx / norm, dy / norm, norm))

    segments: list[list[Any]] = []
    grid_parts_meta: list[dict[str, Any]] = []
    mapped_parts = 0
    total_parts = 0

    for fi, feat in enumerate(grid_geo.get("features") or []):
        props = feat.get("properties") or {}
        layer = props.get("layer")
        if layer == "400kv":
            target_kv = 400
            is_hvdc = False
        elif layer == "275kv":
            target_kv = 275
            is_hvdc = False
        elif layer == "hvdc" and props.get("hvdc_kind") == "domestic":
            target_kv = 500
            is_hvdc = True
        else:
            continue

        geom = feat.get("geometry") or {}
        if geom.get("type") == "LineString":
            coord_lists = [geom["coordinates"]]
        elif geom.get("type") == "MultiLineString":
            coord_lists = geom["coordinates"]
        else:
            continue

        feat_name = str(props.get("name") or "")

        for pi, cl in enumerate(coord_lists):
            if len(cl) < 2:
                continue
            p0 = cl[0]
            p1 = cl[-1]
            pm = cl[len(cl) // 2]
            len_km = _polyline_length_km(cl)
            if len_km < 0.02:
                continue
            seg_dx = (p1[0] - p0[0]) * 0.62
            seg_dy = p1[1] - p0[1]
            seg_len = math.hypot(seg_dx, seg_dy)
            if seg_len < 1e-5:
                # U-loop polyline (e.g. cable ring returning near start): use start -> midpoint vector
                seg_dx = (pm[0] - p0[0]) * 0.62
                seg_dy = pm[1] - p0[1]
                seg_len = max(1e-5, math.hypot(seg_dx, seg_dy))
            total_parts += 1
            len_km = max(0.05, len_km)

            # Handle domestic HVDC directly by matching Western Link / Caithness–Moray / Shetland HVDC
            if is_hvdc:
                matched_h = None
                for pat, eid, hu, hv in hvdc_edge_ids:
                    if pat.search(feat_name):
                        matched_h = (eid, hu, hv)
                        break
                if matched_h is None and hvdc_edge_ids:
                    # Bounded proximity fallback (<= 0.35 deg ~35 km) so unrelated island/distribution
                    # cables (e.g. ANGLE-DC, Invergarry–Stornoway) fall through to local AC corridors.
                    best_hd = 0.35
                    for _, eid, hu, hv in hvdc_edge_ids:
                        hd = point_to_segment_dist_deg(
                            pm[0], pm[1], hu[0], hu[1], hv[0], hv[1]
                        )
                        if hd < best_hd:
                            best_hd = hd
                            matched_h = (eid, hu, hv)
                if matched_h is not None:
                    eid, hu, hv = matched_h
                    dot = seg_dx * ((hv[0] - hu[0]) * 0.62) + seg_dy * (hv[1] - hu[1])
                    sign = 1 if dot >= 0 else -1
                    grid_parts_meta.append(
                        {
                            "fi": fi,
                            "pi": pi,
                            "group": "hvdc",
                            "coords": cl,
                            "len_km": len_km,
                            "assign": (eid, sign),
                        }
                    )
                    continue
                target_kv = 132

            # AC 400 kV / 275 kV line: score every candidate ETYS corridor
            ux_p, uy_p = seg_dx / seg_len, seg_dy / seg_len
            best_eid = None
            best_sign = 1
            best_cost = 1e9
            # Also track a relaxed fallback (no abs_dot rejection) for 90-deg doglegs/bends
            fb_eid = None
            fb_sign = 1
            fb_cost = 1e9

            for eid, ekv, ax, ay, bx, by, edx, edy, _enorm in etys_geom:
                if (
                    pm[0] < min(ax, bx) - 0.45
                    or pm[0] > max(ax, bx) + 0.45
                    or pm[1] < min(ay, by) - 0.45
                    or pm[1] > max(ay, by) + 0.45
                ):
                    continue
                dot = ux_p * edx + uy_p * edy
                abs_dot = abs(dot)
                d_mid = point_to_segment_dist_deg(pm[0], pm[1], ax, ay, bx, by)
                d_p0 = point_to_segment_dist_deg(p0[0], p0[1], ax, ay, bx, by)
                d_p1 = point_to_segment_dist_deg(p1[0], p1[1], ax, ay, bx, by)
                geom_dist = 0.50 * d_mid + 0.25 * d_p0 + 0.25 * d_p1
                if geom_dist > 0.35:
                    continue
                if ekv == target_kv:
                    v_pen = 0.0
                elif ekv >= 275:
                    v_pen = 0.025
                else:
                    v_pen = 0.07
                align_pen = (1.0 - abs_dot) * 0.09
                cost = geom_dist + v_pen + align_pen
                if abs_dot >= 0.35 and cost < best_cost:
                    best_cost = cost
                    best_eid = eid
                    best_sign = 1 if dot >= 0 else -1
                if cost < fb_cost:
                    fb_cost = cost
                    fb_eid = eid
                    fb_sign = 1 if dot >= 0 else -1

            # For short/dogleg segments (< 0.008 deg), leave None first so chain continuity
            # inherits their exact connected corridor; fall back to fb_eid if isolated.
            assign_ac = (
                (best_eid, best_sign)
                if (best_eid is not None and seg_len >= 0.004)
                else None
            )
            grid_parts_meta.append(
                {
                    "fi": fi,
                    "pi": pi,
                    "group": layer,
                    "coords": cl,
                    "len_km": len_km,
                    "assign": assign_ac,
                    "fallback": (best_eid, best_sign)
                    if best_eid is not None
                    else ((fb_eid, fb_sign) if fb_eid is not None else None),
                }
            )

    # Topological chain propagation + monotonic flow continuity along all 400/275/HVDC wires
    tx_hub_pts = [(float(s["lon"]), float(s["lat"])) for s in sites_by_id.values()] + [
        (float(g["lon"]), float(g["lat"])) for g in gsps_list
    ]
    edge_vec_map = {
        eid: (edx, edy) for eid, _kv, _ax, _ay, _bx, _by, edx, edy, _n in etys_geom
    }
    for _pat, eid, hu, hv in hvdc_edge_ids:
        edge_vec_map[eid] = ((hv[0] - hu[0]) * 0.62, hv[1] - hu[1])

    # Wave 1: let connected short/dogleg segments inherit from their real corridor neighbours
    tx_chain_fixes = _enforce_chain_continuity(
        grid_parts_meta, tx_hub_pts, is_132kv=False, edge_vec_by_id=edge_vec_map
    )
    # Apply relaxed geometric fallback for any isolated remaining parts, then re-verify chain orientation
    fb_used = 0
    for pm_rec in grid_parts_meta:
        if pm_rec.get("assign") is None and pm_rec.get("fallback") is not None:
            pm_rec["assign"] = pm_rec["fallback"]
            fb_used += 1
    if fb_used:
        tx_chain_fixes += _enforce_chain_continuity(
            grid_parts_meta, tx_hub_pts, is_132kv=False, edge_vec_by_id=edge_vec_map
        )

    for pm_rec in grid_parts_meta:
        if pm_rec.get("assign") is not None:
            eid, sign = pm_rec["assign"]
            segments.append([pm_rec["fi"], pm_rec["pi"], eid, sign, 1.0])
            mapped_parts += 1
    print(
        f"  400/275/HVDC chain continuity pass: unified/reoriented {tx_chain_fixes} segments ({fb_used} dogleg fallbacks)"
    )

    # 10b. Heal tiny 132 kV OSM gaps, trace true GSP -> 132 kV -> BSP/Primary hierarchy,
    #      and generate underground urban BSP cones + buried ETYS/GSP feeders (`site/static/subtx_inferred.geojson`).
    subtx_segments, _inferred_geo = build_132kv_traced_and_inferred(
        gsps_list, etys_geom, sites_by_id=sites_by_id, grid_geo=grid_geo
    )

    # 11. Sort circuit lists inside each substation site & write outputs
    site_list = []
    site_buses: dict[str, list[int]] = {}
    for sid, sdata in sorted(sites_by_id.items()):
        sdata["circuits"].sort(key=lambda c: (-c["kv"], -c["circuits"], c["peer_name"]))
        site_list.append(sdata)
        site_buses[sid] = sdata["bus_indices"]

    now_iso = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")

    # Write audited gsps.json
    gsps_payload["etys_audited_utc"] = now_iso
    GSPS_PATH.write_text(
        json.dumps(gsps_payload, separators=(",", ":")), encoding="utf-8"
    )

    # Write etys_substations.json
    etys_subs_payload = {
        "generated_utc": now_iso,
        "bus_count": n_buses,
        "site_count": len(site_list),
        "ac_corridor_count": len(real_edge_lookup),
        "ac_circuit_count": sum(e["circuits"] for e in real_edge_lookup),
        "hvdc_count": len(hvdc_edge_ids),
        "sites": site_list,
    }
    ETYS_SUBS_OUT.write_text(
        json.dumps(etys_subs_payload, separators=(",", ":")), encoding="utf-8"
    )

    # Write flow_model.json
    flow_payload = {
        "generated_utc": now_iso,
        "model_type": "etys_688",
        "slack_bus": slack_bus,
        "buses": compact_buses,
        "edges": compact_edges,
        "segments": segments,
        "subtx_segments": subtx_segments,
        "station_bus": station_bus,
        "gsp_bus": gsp_bus,
        "ic_bus": ic_bus,
        "site_buses": site_buses,
    }
    FLOW_MODEL_OUT.write_text(
        json.dumps(flow_payload, separators=(",", ":")), encoding="utf-8"
    )

    print(
        f"  GSP audit: {updated_gsp_coords} GSP coordinates refined, "
        f"{exact_gsp_hits}/{len(gsps_list)} exact ETYS bus matches"
    )
    print(
        f"  Station mapping: {len(station_bus)} stations ({exact_station_hits} exact ETYS stem matches)"
    )
    print(
        f"  OSM projection: {mapped_parts}/{total_parts} grid_lines.geojson segments mapped to ETYS corridors"
    )
    print(
        f"  Wrote {ETYS_SUBS_OUT.name} ({ETYS_SUBS_OUT.stat().st_size / 1024:.1f} KB), "
        f"{FLOW_MODEL_OUT.name} ({FLOW_MODEL_OUT.stat().st_size / 1024:.1f} KB), "
        f"{GSPS_PATH.name} ({GSPS_PATH.stat().st_size / 1024:.1f} KB)"
    )
    return flow_payload


if __name__ == "__main__":
    build_etys_assets()
