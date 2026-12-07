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


if __name__ == "__main__":
    unittest.main()
