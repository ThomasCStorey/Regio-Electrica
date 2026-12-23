import json
import math
import time
import unittest
from pathlib import Path

from scripts.build_etys import crosses_major_estuary
from scripts.fetch_grid import solve_dc_power_flow_detailed

REPO_ROOT = Path(__file__).resolve().parent.parent
FLOW_MODEL_PATH = REPO_ROOT / "site" / "static" / "flow_model.json"
ETYS_SUBS_PATH = REPO_ROOT / "site" / "static" / "etys_substations.json"
GSPS_PATH = REPO_ROOT / "site" / "static" / "gsps.json"


class TestEtysTransmissionModel(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.flow_model = json.loads(FLOW_MODEL_PATH.read_text(encoding="utf-8"))
        cls.etys_subs = json.loads(ETYS_SUBS_PATH.read_text(encoding="utf-8"))
        cls.gsps = json.loads(GSPS_PATH.read_text(encoding="utf-8"))

    def test_etys_graph_is_single_connected_component(self) -> None:
        self.assertEqual(self.flow_model.get("model_type"), "etys_688")
        buses = self.flow_model["buses"]
        edges = self.flow_model["edges"]
        n = len(buses)
        self.assertGreaterEqual(n, 680)

        adj: list[list[int]] = [[] for _ in range(n)]
        for e in edges:
            adj[e["u"]].append(e["v"])
            adj[e["v"]].append(e["u"])

        visited = [False] * n
        stack = [0]
        visited[0] = True
        while stack:
            cur = stack.pop()
            for nb in adj[cur]:
                if not visited[nb]:
                    visited[nb] = True
                    stack.append(nb)

        self.assertTrue(all(visited), f"Disconnected buses: {visited.count(False)}")

    def test_gsp_coordinate_audit_and_exact_mapping(self) -> None:
        gsp_by_id = {g["id"]: g for g in self.gsps["gsps"]}
        # SANX must stay in Glasgow (not St Andrews, Fife)
        self.assertLess(abs(gsp_by_id["SANX"]["lat"] - 55.844), 0.05)
        # LINM must stay in South Lanarkshire (near Coalburn)
        self.assertLess(abs(gsp_by_id["LINM"]["lat"] - 55.672), 0.05)
        # BEDDT1 updated to verified Beddington 400 kV site
        self.assertLess(abs(gsp_by_id["BEDDT1"]["lat"] - 51.374), 0.02)

        bus_ids = {b[2] for b in self.flow_model["buses"]}
        exact_matches = sum(1 for gid in gsp_by_id if gid in bus_ids)
        self.assertGreaterEqual(exact_matches, 330)

        # DUNH1 must have valid Scottish coordinates
        dunh = next((b for b in self.flow_model["buses"] if b[2] == "DUNH1"), None)
        self.assertIsNotNone(dunh)
        self.assertTrue(55.0 < dunh[1] < 55.6)

    def test_dc_power_flow_satisfies_kcl_and_runtime_budget(self) -> None:
        # Synthetic generation + GSP load test across GB
        stations = [
            {"id": st_id, "mw": 350.0 if i % 4 == 0 else 0.0}
            for i, st_id in enumerate(self.flow_model["station_bus"].keys())
        ]
        interconnectors = [
            {"fuel_type": "INTFR", "mw": 1200.0},
            {"fuel_type": "INTNSL", "mw": -500.0},
        ]
        gsp_demand = {gid: 80.0 for gid in self.flow_model["gsp_bus"].keys()}

        t0 = time.perf_counter()
        res = solve_dc_power_flow_detailed(
            self.flow_model, stations, interconnectors, gsp_demand
        )
        elapsed = time.perf_counter() - t0
        self.assertLess(elapsed, 0.8, f"Solver too slow: {elapsed:.3f}s")
        self.assertGreater(len(res["corridor_flows"]), 750)
        self.assertGreater(len(res["etys_site_flows"]), 450)
        self.assertGreater(len(res["pinch_points"]), 0)
        self.assertGreater(len(res["flop_transfers"]), 0)

        # Verify total net injection conservation across all sites sums near 0
        total_net = sum(v[2] for v in res["etys_site_flows"].values())
        self.assertLess(abs(total_net), 25.0)

        # Verify every site in etys_substations.json has valid circuit references
        edge_ids = {int(e["id"]) for e in self.flow_model["edges"] if not e.get("virtual")}
        for s in self.etys_subs["sites"]:
            for c in s["circuits"]:
                self.assertIn(int(c["edge_id"]), edge_ids)

    def test_osm_segments_projection_complete(self) -> None:
        segs = self.flow_model["segments"]
        self.assertGreaterEqual(len(segs), 650)
        edge_ids = {int(e["id"]) for e in self.flow_model["edges"] if not e.get("virtual")}
        for _fi, _pi, eid, sign, share in segs:
            self.assertIn(int(eid), edge_ids)
            self.assertIn(sign, (-1, 1))
            self.assertTrue(0.0 < float(share) <= 1.0)

        # Verify 100% of active 400/275/domestic-HVDC parts are mapped (zero dead lines)
        grid_geo = json.loads((REPO_ROOT / "site" / "static" / "grid_lines.geojson").read_text(encoding="utf-8"))
        active_parts = 0
        for feat in grid_geo["features"]:
            p = feat.get("properties") or {}
            if p.get("layer") == "construction" or p.get("hvdc_kind") in ("interconnector", "subsea_ac"):
                continue
            g = feat.get("geometry") or {}
            active_parts += 1 if g.get("type") == "LineString" else len(g.get("coordinates") or [])
        self.assertEqual(len(segs), active_parts, "Every active 400/275/HVDC line part must be mapped")

        # Verify 100% of 132 kV parts are mapped (zero dead 132 kV lines)
        subtx_geo = json.loads((REPO_ROOT / "site" / "static" / "subtransmission_132kv.geojson").read_text(encoding="utf-8"))
        sub_parts = 0
        for feat in subtx_geo["features"]:
            g = feat.get("geometry") or {}
            sub_parts += 1 if g.get("type") == "LineString" else len(g.get("coordinates") or [])
        self.assertEqual(len(self.flow_model.get("subtx_segments") or []), sub_parts)

    def test_132kv_gap_healing_wire_trace_and_underground_cones(self) -> None:
        inferred_path = REPO_ROOT / "site" / "static" / "subtx_inferred.geojson"
        primary_path = REPO_ROOT / "site" / "static" / "primary_substations.json"
        self.assertTrue(inferred_path.exists())
        inferred = json.loads(inferred_path.read_text(encoding="utf-8"))
        prims = json.loads(primary_path.read_text(encoding="utf-8"))["items"]

        bridges = [f for f in inferred["features"] if f["properties"].get("kind") == "healed_bridge"]
        cones = [f for f in inferred["features"] if f["properties"].get("kind") == "underground_cone"]
        pulses = [f for f in inferred["features"] if f["properties"].get("kind") == "underground_pulse"]
        ug_tx = [f for f in inferred["features"] if f["properties"].get("kind") == "underground_tx"]

        self.assertGreaterEqual(len(bridges), 25)
        for b in bridges:
            self.assertLessEqual(b["properties"]["dist_m"], 1250)
            self.assertEqual(b["geometry"]["type"], "LineString")

        self.assertGreater(len(cones), 40)
        self.assertEqual(len(cones), len(pulses))
        for c in cones:
            ring = c["geometry"]["coordinates"][0]
            self.assertGreaterEqual(len(ring), 6)
            self.assertEqual(ring[0], ring[-1])
            self.assertLessEqual(float(c["properties"].get("dist_km", 0)), 7.5)
            p0, p1 = ring[0], ring[len(ring) // 2]
            self.assertFalse(
                crosses_major_estuary(p0[0], p0[1], p1[0], p1[1]),
                f"Underground BSP cone crosses major estuary: {c['properties']}",
            )

        self.assertGreaterEqual(len(ug_tx), 25)
        ug_ids = {f["properties"].get("id", "") for f in ug_tx}
        self.assertTrue(any("DEVM4" in uid for uid in ug_ids), "Devol Moor buried feeder missing")
        self.assertTrue(any("DINO4" in uid for uid in ug_ids), "Dinorwig buried feeder missing")

        # Verify Kilbowie GSP (KILB) and ETYS site (KILB1) are unified onto one physical location
        gsp_by_id = {g["id"]: g for g in self.gsps["gsps"]}
        site_by_id = {s["id"]: s for s in self.etys_subs["sites"]}
        self.assertLess(abs(gsp_by_id["KILB"]["lat"] - site_by_id["KILB1"]["lat"]), 0.001)
        self.assertLess(abs(gsp_by_id["KILB"]["lon"] - site_by_id["KILB1"]["lon"]), 0.001)

        traced_count = sum(1 for r in prims if len(r) >= 11 and r[10] == 1)
        self.assertGreater(traced_count, 1000)

        subtx_segs = self.flow_model.get("subtx_segments") or []
        modes = {s[2] for s in subtx_segs}
        self.assertTrue({"e", "t", "g"}.issubset(modes))

    def test_harmonized_station_spurs_and_substation_snapping(self) -> None:
        spurs_path = REPO_ROOT / "site" / "static" / "station_spurs.geojson"
        self.assertTrue(spurs_path.exists())
        spurs = json.loads(spurs_path.read_text(encoding="utf-8"))
        feats = spurs.get("features") or []
        self.assertGreaterEqual(len(feats), 250)
        by_id = {f["properties"]["station_id"]: f["properties"] for f in feats}
        self.assertIn("lynemouth-generator", by_id)
        self.assertEqual(by_id["lynemouth-generator"]["target_kind"], "bsp")
        self.assertLess(by_id["lynemouth-generator"]["dist_km"], 1.5)
        for sid in ("dogger-bank-a", "dogger-bank-b", "hornsea", "hornsea-two", "viking-wind-farm"):
            self.assertIn(sid, by_id, f"Missing station spur for {sid}")

        # Verify visual spurs and DC power flow station_bus point to the EXACT same ETYS site
        buses = self.flow_model["buses"]
        station_bus = self.flow_model["station_bus"]
        gsp_to_etys = {g["id"]: g.get("etys_site_id") for g in self.gsps["gsps"]}
        prims = json.loads((REPO_ROOT / "site" / "static" / "primary_substations.json").read_text(encoding="utf-8"))["items"]
        prim_to_gsp = {str(r[0]): r[6] for r in prims}
        mismatches = []
        for sid, sp in by_id.items():
            b_idx = station_bus.get(sid)
            if b_idx is None:
                continue
            dc_site = buses[b_idx][4]
            tkind = sp.get("target_kind")
            tid = str(sp.get("target_id") or "")
            spur_site = None
            if tkind == "etys":
                spur_site = tid
            elif tkind == "gsp":
                spur_site = gsp_to_etys.get(tid) or tid
            elif tkind == "bsp":
                spur_site = gsp_to_etys.get(prim_to_gsp.get(tid, ""))
            if spur_site and dc_site and spur_site != dc_site:
                mismatches.append((sid, dc_site, spur_site))
        self.assertEqual(mismatches, [], f"Station spur vs DC bus mismatches: {mismatches[:5]}")

        # Verify major offshore landfalls & no Broadford-Dunbeath phantom wormhole edge
        self.assertEqual(buses[station_bus["dogger-bank-a"]][4], "CREB4")
        self.assertEqual(buses[station_bus["dogger-bank-b"]][4], "CREB4")
        self.assertEqual(buses[station_bus["hornsea-two"]][4], "KILL4")
        self.assertEqual(buses[station_bus["hunterston-generator"]][4], "HUNE4")
        self.assertEqual(buses[station_bus["crauchan"]][4], "CRUA2")
        bad_edge = [
            e for e in self.flow_model["edges"]
            if {e.get("u_site"), e.get("v_site")} == {"BROA_P", "DUBE1"}
        ]
        self.assertEqual(bad_edge, [], "Phantom 186 km Broadford-Dunbeath edge must not exist")

    def test_etys_voltage_integrity_flop_signs_and_shetland_hvdc(self) -> None:
        import math
        import re

        buses = self.flow_model["buses"]
        edges = self.flow_model["edges"]
        bus_by_id = {b[2]: b for b in buses}
        site_flop = {s["id"]: s.get("minor_flop", "") for s in self.etys_subs["sites"]}

        # 1. Explicit 5-char ETYS 132/275 kV busbars must not be promoted to 400 kV,
        #    while 400 kV Supergrid hubs/interconnector landfalls resolve to 400 kV.
        self.assertEqual(bus_by_id["ABBA1"][3], 132)
        self.assertEqual(bus_by_id["BLYT2"][3], 275)
        self.assertEqual(bus_by_id["SPIT2"][3], 275)
        for hub400 in ("DRAX_1", "SELL_1", "CANTN1", "DUNG", "KEMS_1", "RICH_J", "CONQA1", "CHIL", "LOVE_1", "BOLN_1", "PEMB_1"):
            self.assertEqual(bus_by_id[hub400][3], 400, f"{hub400} should be 400 kV")
        promoted_1 = [
            b[2] for b in buses
            if re.match(r"^[A-Z]{4}1[-]?$", b[2]) and b[2] != "SEAB1" and b[3] == 400
        ]
        promoted_2 = [
            b[2] for b in buses
            if re.match(r"^[A-Z]{4}2[-]?$", b[2]) and b[3] == 400
        ]
        self.assertEqual(promoted_1, [])
        self.assertEqual(promoted_2, [])

        # 2. Inter-FLOP edge orientation must match u -> v (zero reversed pairs)
        for e in edges:
            fp = e.get("flop_pair")
            if fp:
                fa, fb = [x.strip() for x in re.split(r"->|→|–|-", fp, maxsplit=1)]
                fu = site_flop.get(buses[e["u"]][4], "")
                fv = site_flop.get(buses[e["v"]][4], "")
                self.assertFalse(
                    fu == fb and fv == fa,
                    f"Reversed flop_pair on edge {e['id']}: {fp} vs {fu}->{fv}",
                )

        # 3. SGT couplers must be strictly intra-site (no cross-site shorts)
        for e in edges:
            if e.get("sgt") or e.get("virtual"):
                bu, bv = buses[e["u"]], buses[e["v"]]
                self.assertEqual(bu[4], bv[4], f"Cross-site SGT short: {bu[2]} ({bu[4]}) <-> {bv[2]} ({bv[4]})")
                dlat = math.radians(bv[1] - bu[1])
                dlon = math.radians(bv[0] - bu[0])
                a = (
                    math.sin(dlat / 2) ** 2
                    + math.cos(math.radians(bu[1])) * math.cos(math.radians(bv[1])) * math.sin(dlon / 2) ** 2
                )
                d_km = 2 * 6371.0 * math.asin(math.sqrt(min(1.0, a)))
                self.assertLessEqual(d_km, 2.5)

        # 4. Shetland HVDC exists and Viking Wind Farm attaches to KERG_HVDC
        self.assertIn("KERG_HVDC", bus_by_id)
        hvdc_edges = [e for e in edges if e.get("hvdc")]
        self.assertGreaterEqual(len(hvdc_edges), 3)
        shet_edges = [e for e in hvdc_edges if "Shetland" in e.get("name", "")]
        self.assertEqual(len(shet_edges), 1)
        self.assertEqual(buses[self.flow_model["station_bus"]["viking-wind-farm"]][2], "KERG_HVDC")

        # 5. Non-Western-Link domestic cables must NOT fall back onto Western Link
        wl_ids = {e["id"] for e in hvdc_edges if "Western" in e.get("name", "")}
        segs = {(s[0], s[1]): s[2] for s in self.flow_model["segments"]}
        grid = json.loads((REPO_ROOT / "site" / "static" / "grid_lines.geojson").read_text(encoding="utf-8"))
        for fi, feat in enumerate(grid["features"]):
            name = str(feat.get("properties", {}).get("name") or "").lower()
            if "angle" in name or "stornoway" in name:
                nparts = len(feat["geometry"]["coordinates"]) if feat["geometry"]["type"] == "MultiLineString" else 1
                for pi in range(nparts):
                    self.assertNotIn(segs.get((fi, pi)), wl_ids, f"{name} mis-mapped to Western Link")

        # 6. Primary substation dno_id stays synchronized with parent GSP dno_region_id
        prims = json.loads((REPO_ROOT / "site" / "static" / "primary_substations.json").read_text(encoding="utf-8"))["items"]
        gsp_dno = {g["id"]: g.get("dno_region_id") for g in self.gsps["gsps"]}
        for row in prims:
            gid, did = row[6], row[7]
            if gid and gid in gsp_dno and gsp_dno[gid] is not None:
                self.assertEqual(did, gsp_dno[gid])


if __name__ == "__main__":
    unittest.main()
