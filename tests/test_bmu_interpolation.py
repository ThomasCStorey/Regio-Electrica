"""Unit tests for PN linear interpolation, BOALF acceptance overlay, and station aggregation."""

from __future__ import annotations

import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from scripts.fetch_grid import (  # noqa: E402
    REMIT_CAUSE_LABELS,
    aggregate_stations,
    allocate_gsp_demand,
    apply_section_fallback,
    build_fuel_mix,
    classify_neso_warnings,
    compute_bmu_outputs,
    compute_model_validation,
    downsample_frequency_trace,
    enrich_dso_regions,
    process_remit_outages,
    solve_dc_power_flow,
    update_rolling_history,
)


class BMUInterpolationTests(unittest.TestCase):
    def test_pn_linear_interpolation_without_boalf(self) -> None:
        pn = [
            {
                "bmUnit": "T_DRAXX-1",
                "nationalGridBmUnit": "DRAXX-1",
                "timeFrom": "2026-12-02T14:30:00Z",
                "timeTo": "2026-12-02T15:00:00Z",
                "levelFrom": 400,
                "levelTo": 600,
            }
        ]
        target = datetime(2026, 12, 2, 14, 45, 0, tzinfo=timezone.utc)
        out = compute_bmu_outputs(pn, [], target)
        self.assertIn("T_DRAXX-1", out)
        self.assertAlmostEqual(out["T_DRAXX-1"]["fpn_mw"], 500.0)
        self.assertAlmostEqual(out["T_DRAXX-1"]["mw"], 500.0)
        self.assertFalse(out["T_DRAXX-1"]["boalf_active"])

    def test_boalf_highest_acceptance_number_overrides_overlapping_segments(self) -> None:
        pn = [
            {
                "bmUnit": "T_SGRWO-1",
                "nationalGridBmUnit": "SGRWO-1",
                "timeFrom": "2026-12-02T14:30:00Z",
                "timeTo": "2026-12-02T15:00:00Z",
                "levelFrom": 180,
                "levelTo": 180,
            }
        ]
        # Two overlapping BOALF acceptances at 14:40:00Z; higher acceptanceNumber (20500) must win.
        boalf = [
            {
                "bmUnit": "T_SGRWO-1",
                "nationalGridBmUnit": "SGRWO-1",
                "acceptanceNumber": 20410,
                "timeFrom": "2026-12-02T14:35:00Z",
                "timeTo": "2026-12-02T14:55:00Z",
                "levelFrom": 120,
                "levelTo": 120,
                "soFlag": False,
            },
            {
                "bmUnit": "T_SGRWO-1",
                "nationalGridBmUnit": "SGRWO-1",
                "acceptanceNumber": 20500,
                "timeFrom": "2026-12-02T14:35:00Z",
                "timeTo": "2026-12-02T14:45:00Z",
                "levelFrom": 100,
                "levelTo": 40,
                "soFlag": True,
            },
        ]
        target = datetime(2026, 12, 2, 14, 40, 0, tzinfo=timezone.utc)
        out = compute_bmu_outputs(pn, boalf, target)
        row = out["T_SGRWO-1"]
        self.assertAlmostEqual(row["fpn_mw"], 180.0)
        self.assertAlmostEqual(row["mw"], 70.0)
        self.assertTrue(row["boalf_active"])
        self.assertEqual(row["acceptance_number"], 20500)
        self.assertTrue(row["so_flag"])

    def test_negative_pumping_and_unmapped_bmu_tracking(self) -> None:
        registry = {
            "stations": {
                "dinorwig": {
                    "id": "dinorwig",
                    "name": "Dinorwig",
                    "fuel": "PS",
                    "lat": 53.12,
                    "lon": -4.11,
                    "capacity_mw": 1728.0,
                    "bmus": ["T_DINO-1"],
                    "ngc_bmus": ["DINO-1"],
                },
                "seagreen": {
                    "id": "seagreen",
                    "name": "Seagreen",
                    "fuel": "WIND",
                    "lat": 56.59,
                    "lon": -1.75,
                    "capacity_mw": 1075.0,
                    "bmus": ["T_SGRWO-1"],
                    "ngc_bmus": ["SGRWO-1"],
                },
            },
            "bmu_to_station": {
                "T_DINO-1": "dinorwig",
                "DINO-1": "dinorwig",
                "T_SGRWO-1": "seagreen",
                "SGRWO-1": "seagreen",
            },
        }
        bmu_outputs = {
            "T_DINO-1": {
                "bmu_id": "T_DINO-1",
                "ngc_bmu_id": "DINO-1",
                "fpn_mw": -280.0,
                "mw": -280.0,
                "boalf_active": False,
                "acceptance_number": None,
                "so_flag": False,
            },
            "T_SGRWO-1": {
                "bmu_id": "T_SGRWO-1",
                "ngc_bmu_id": "SGRWO-1",
                "fpn_mw": 180.0,
                "mw": 70.0,
                "boalf_active": True,
                "acceptance_number": 20500,
                "so_flag": True,
            },
            # Active unmapped generator > 20 MW -> must be logged
            "T_NEWWF-1": {
                "bmu_id": "T_NEWWF-1",
                "ngc_bmu_id": "NEWWF-1",
                "fpn_mw": 85.0,
                "mw": 85.0,
                "boalf_active": False,
                "acceptance_number": None,
                "so_flag": False,
            },
            # Supplier retail portfolio (2__*) & interconnector (I_*) -> excluded from unmapped stations
            "2__SUPP001": {
                "bmu_id": "2__SUPP001",
                "ngc_bmu_id": "SUPP01",
                "fpn_mw": -500.0,
                "mw": -500.0,
                "boalf_active": False,
                "acceptance_number": None,
                "so_flag": False,
            },
            "I_IED-NSL1": {
                "bmu_id": "I_IED-NSL1",
                "ngc_bmu_id": "NSL1",
                "fpn_mw": 1400.0,
                "mw": 1400.0,
                "boalf_active": False,
                "acceptance_number": None,
                "so_flag": False,
            },
        }

        stations, unmapped = aggregate_stations(registry, bmu_outputs)
        by_id = {s["id"]: s for s in stations}

        self.assertEqual(by_id["dinorwig"]["mw"], -280.0)
        self.assertEqual(by_id["dinorwig"]["status"], "charging")

        self.assertEqual(by_id["seagreen"]["mw"], 70.0)
        self.assertEqual(by_id["seagreen"]["fpn_mw"], 180.0)
        self.assertEqual(by_id["seagreen"]["curtailed_mw"], 110.0)
        self.assertEqual(by_id["seagreen"]["status"], "generating")

        self.assertEqual(len(unmapped), 1)
        self.assertEqual(unmapped[0]["bmu_id"], "T_NEWWF-1")

    def test_signed_fuelinst_preserves_exports_and_pumping_signs(self) -> None:
        raw_outturn = [
            {"fuelType": "WIND", "currentUsage": 10000.0},
            {"fuelType": "CCGT", "currentUsage": 10000.0},
            {"fuelType": "PS", "currentUsage": 0.0},
            {"fuelType": "INTNSL", "currentUsage": 1400.0},
            {"fuelType": "INTEW", "currentUsage": 0.0},
        ]
        signed = {"PS": -450.0, "INTNSL": 1400.0, "INTEW": -500.0}
        mix = build_fuel_mix(raw_outturn, signed_overrides=signed)
        summary = mix["summary"]

        # Positive generation denominator stays 20,000 MW (pumping -450 MW not folded in)
        self.assertEqual(summary["total_generation_mw"], 20000.0)
        self.assertEqual(summary["net_generation_mw"], 19550.0)
        self.assertEqual(summary["renewable_pct"], 50.0)
        self.assertEqual(summary["interconnector_import_mw"], 1400.0)
        self.assertEqual(summary["interconnector_export_mw"], -500.0)
        self.assertEqual(summary["net_interconnector_mw"], 900.0)

        ic_by_code = {r["fuel_type"]: r for r in mix["interconnectors"]}
        self.assertEqual(ic_by_code["INTEW"]["mw"], -500.0)
        gen_by_code = {r["fuel_type"]: r for r in mix["generation"]}
        self.assertEqual(gen_by_code["PS"]["mw"], -450.0)
        self.assertEqual(gen_by_code["PS"]["pct"], 0.0)

    def test_remit_latest_revision_and_active_window_filtering(self) -> None:
        now = datetime(2026, 12, 2, 17, 0, 0, tzinfo=timezone.utc)
        bmu_map = {"GRAI-6": "grain", "T_GRAI-6": "grain", "DRAXX-2": "drax"}
        remit = [
            # Older revision of mrid-1 (300 MW) superseded by rev 2 (425 MW)
            {
                "mrid": "mrid-1",
                "revisionNumber": 1,
                "eventStatus": "Active",
                "affectedUnit": "GRAI-6",
                "unavailableCapacity": 300.0,
                "normalCapacity": 450.0,
                "unavailabilityType": "Unplanned",
                "cause": "Trip",
                "eventStartTime": "2026-12-02T12:00:00Z",
                "eventEndTime": "2026-12-02T21:00:00Z",
            },
            {
                "mrid": "mrid-1",
                "revisionNumber": 2,
                "eventStatus": "Active",
                "affectedUnit": "GRAI-6",
                "unavailableCapacity": 425.0,
                "normalCapacity": 450.0,
                "unavailabilityType": "Unplanned",
                "cause": "Under investigation",
                "eventStartTime": "2026-12-02T12:00:00Z",
                "eventEndTime": "2026-12-02T21:00:00Z",
            },
            # Dismissed outage on rev 2 -> must be ignored
            {
                "mrid": "mrid-2",
                "revisionNumber": 1,
                "eventStatus": "Active",
                "affectedUnit": "DRAXX-2",
                "unavailableCapacity": 645.0,
                "unavailabilityType": "Planned",
                "cause": "B20",
                "eventStartTime": "2026-12-02T10:00:00Z",
                "eventEndTime": "2026-12-03T10:00:00Z",
            },
            {
                "mrid": "mrid-2",
                "revisionNumber": 2,
                "eventStatus": "Dismissed",
                "affectedUnit": "DRAXX-2",
                "unavailableCapacity": 645.0,
                "unavailabilityType": "Planned",
                "cause": "B20",
                "eventStartTime": "2026-12-02T10:00:00Z",
                "eventEndTime": "2026-12-03T10:00:00Z",
            },
            # Future outage -> outside active window
            {
                "mrid": "mrid-3",
                "revisionNumber": 1,
                "eventStatus": "Active",
                "affectedUnit": "DRAXX-2",
                "unavailableCapacity": 200.0,
                "unavailabilityType": "Planned",
                "cause": "B20",
                "eventStartTime": "2026-12-05T00:00:00Z",
                "eventEndTime": "2026-12-06T00:00:00Z",
            },
        ]
        out = process_remit_outages(remit, bmu_map, now)
        self.assertIn("grain", out)
        self.assertNotIn("drax", out)
        self.assertEqual(len(out["grain"]), 1)
        self.assertEqual(out["grain"][0]["unavailable_mw"], 425.0)
        self.assertEqual(out["grain"][0]["cause"], "Under investigation")

    def test_neso_warning_step_classification_and_frequency_downsampling(self) -> None:
        now = datetime(2026, 12, 2, 17, 30, 0, tzinfo=timezone.utc)
        routine = [
            {
                "publishTime": "2026-12-02T14:00:00Z",
                "warningType": "SO-SO TRADES",
                "warningText": "Excess energy prices over IFA",
            }
        ]
        res_normal = classify_neso_warnings(routine, now)
        self.assertEqual(res_normal["level"], 0)
        self.assertEqual(res_normal["label"], "Normal")
        self.assertEqual(res_normal["info_notice_count"], 1)

        escalated = routine + [
            {
                "publishTime": "2026-12-02T16:30:00Z",
                "warningType": "SYSTEM WARNING",
                "warningText": "Electricity Margin Notice issued for evening peak",
            },
            {
                "publishTime": "2026-12-02T17:00:00Z",
                "warningType": "HRDR",
                "warningText": "High Risk of Demand Reduction",
            },
        ]
        res_high = classify_neso_warnings(escalated, now)
        self.assertEqual(res_high["level"], 2)
        self.assertEqual(len(res_high["active_warnings"]), 2)

        freq_rows = [
            {"measurementTime": "2026-12-02T17:28:15Z", "frequency": 49.985},
            {"measurementTime": "2026-12-02T17:28:45Z", "frequency": 49.992},
            {"measurementTime": "2026-12-02T17:29:15Z", "frequency": 50.014},
        ]
        hz, ts, trace = downsample_frequency_trace(freq_rows)
        self.assertEqual(hz, 50.014)
        self.assertEqual(ts, "2026-12-02T17:29:15Z")
        self.assertEqual(len(trace), 2)
        self.assertEqual(trace[0]["hz"], 49.992)

    def test_resilient_section_fallback_and_rolling_24h_history(self) -> None:
        prev_live = {
            "boundaries": {"B6": {"flow_mw": 4500.0, "limit_mw": 5200.0}},
            "dno_carbon": {"1": {"forecast": 12}},
        }
        val, status, fell_back = apply_section_fallback(
            {}, "error: HTTP 503", prev_live, ("boundaries",)
        )
        self.assertTrue(fell_back)
        self.assertEqual(val["B6"]["flow_mw"], 4500.0)
        self.assertIn("fallback", status)

        now = datetime(2026, 12, 2, 18, 0, 0, tzinfo=timezone.utc)
        prev_hist = {
            "points": [
                {"t": "2026-12-01T17:00:00Z", "supply_mw": 35000.0},  # >24h old -> pruned
                {"t": "2026-12-02T17:30:00Z", "supply_mw": 39500.0},  # kept
            ]
        }
        snap = {
            "updated_utc": "2026-12-02T18:00:00Z",
            "settlement_period": 37,
            "fuel_mix": {
                "summary": {
                    "total_supply_mw": 41200.0,
                    "total_generation_mw": 36000.0,
                    "net_interconnector_mw": 5200.0,
                    "renewable_pct": 25.0,
                    "low_carbon_pct": 42.0,
                },
                "generation": [{"fuel_type": "WIND", "mw": 8000.0}],
            },
            "system": {"frequency_hz": 50.01, "imbalance_price_gbp_mwh": 180.0},
            "boundaries": {"B6": {"flow_mw": 4800.0, "limit_mw": 5250.0}},
            "meta": {"station_summary": {"curtailed_wind_mw": 300.0}},
        }
        hist = update_rolling_history(prev_hist, snap, now)
        self.assertEqual(len(hist["points"]), 2)
        self.assertEqual(hist["points"][0]["t"], "2026-12-02T17:30:00Z")
        self.assertEqual(hist["points"][1]["supply_mw"], 41200.0)
        self.assertEqual(hist["points"][1]["wind_mw"], 8000.0)

    def test_gsp_demand_allocation_and_dc_power_flow_kcl(self) -> None:
        gsps_reg = {
            "gsps": [
                {"id": "GSP_A", "dno_region_id": 13, "weight_in_dso": 0.6},
                {"id": "GSP_B", "dno_region_id": 13, "weight_in_dso": 0.4},
                {"id": "GSP_C", "dno_region_id": 1, "weight_in_dso": 1.0},
            ]
        }
        dno_regions = {
            "13": {"est_total_demand_mw": 1000.0},
            "1": {"est_total_demand_mw": 200.0},
        }
        gsp_dem = allocate_gsp_demand(gsps_reg, dno_regions)
        self.assertEqual(gsp_dem, {"GSP_A": 600.0, "GSP_B": 400.0, "GSP_C": 200.0})

        # Embedded solar & embedded exports reduce net transmission GSP draw
        dno_with_solar = {
            "13": {"est_total_demand_mw": 1000.0, "solar_mw": 250.0, "embedded_export_mw": 50.0},
            "1": {"est_total_demand_mw": 200.0, "solar_mw": 0.0, "embedded_export_mw": 0.0},
        }
        gsp_dem_net = allocate_gsp_demand(gsps_reg, dno_with_solar)
        self.assertEqual(gsp_dem_net, {"GSP_A": 420.0, "GSP_B": 280.0, "GSP_C": 200.0})

        # 4-bus meshed ring: 0-1 (b=2), 1-2 (b=2), 0-3 (b=1), 3-2 (b=1), 1-3 (b=1)
        # Bus 0: +1000 MW wind + +200 MW IC = +1200 MW injection
        # Bus 2: -1000 MW London GSPs (GSP_A + GSP_B)
        # Bus 3: -200 MW local GSP (GSP_C)
        model = {
            "slack_bus": 2,
            "buses": [[0.0, 56.0], [0.0, 54.0], [0.0, 51.5], [-1.0, 53.0]],
            "edges": [
                {"id": 0, "u": 0, "v": 1, "b": 2.0, "virtual": False},
                {"id": 1, "u": 1, "v": 2, "b": 2.0, "virtual": False},
                {"id": 2, "u": 0, "v": 3, "b": 1.0, "virtual": False},
                {"id": 3, "u": 3, "v": 2, "b": 1.0, "virtual": False},
                {"id": 4, "u": 1, "v": 3, "b": 1.0, "virtual": False},
            ],
            "station_bus": {"wind-north": 0},
            "ic_bus": {"INTNSL": 0},
            "gsp_bus": {"GSP_A": 2, "GSP_B": 2, "GSP_C": 3},
        }
        stations = [{"id": "wind-north", "mw": 1000.0}]
        ics = [{"fuel_type": "INTNSL", "mw": 200.0}]
        flows = solve_dc_power_flow(model, stations, ics, gsp_dem)

        # Verify KCL at every bus: sum(outflow) - sum(inflow) == P_i
        # Bus 0: f01 + f03 == +1200 MW
        self.assertAlmostEqual(flows["0"] + flows["2"], 1200.0, delta=0.2)
        # Bus 1 (transit): -f01 + f12 + f13 == 0 MW
        self.assertAlmostEqual(-flows["0"] + flows["1"] + flows["4"], 0.0, delta=0.2)
        # Bus 3: -f03 - f13 + f32 == -200 MW
        self.assertAlmostEqual(-flows["2"] - flows["4"] + flows["3"], -200.0, delta=0.2)
        # Bus 2 (slack sink): -f12 - f32 == -1000 MW
        self.assertAlmostEqual(-flows["1"] - flows["3"], -1000.0, delta=0.2)
        # Verify KVL around loop 0-1-3-0: f01/2 + f13/1 - f03/1 == 0
        self.assertAlmostEqual(flows["0"] / 2.0 + flows["4"] / 1.0 - flows["2"] / 1.0, 0.0, delta=0.2)
        # North -> South positive flow on main corridor 0->1->2
        self.assertGreater(flows["0"], 0.0)
        self.assertGreater(flows["1"], 0.0)

        # Swap source to South (Bus 2) and sink to North (Bus 0): flow must reverse sign!
        swapped_model = dict(model, station_bus={"gas-south": 2}, gsp_bus={"GSP_N": 0})
        flows_rev = solve_dc_power_flow(
            swapped_model, [{"id": "gas-south", "mw": 600.0}], [], {"GSP_N": 600.0}
        )
        self.assertLess(flows_rev["0"], 0.0)
        self.assertLess(flows_rev["1"], 0.0)

    def test_pn_boalf_ngc_unification_and_boalf_only_fpn_zero(self) -> None:
        pn = [
            {
                "bmUnit": "T_DRAXX-1",
                "nationalGridBmUnit": "DRAXX-1",
                "timeFrom": "2026-12-02T14:30:00Z",
                "timeTo": "2026-12-02T15:00:00Z",
                "levelFrom": 500,
                "levelTo": 500,
            }
        ]
        # BOALF omits bmUnit and supplies only nationalGridBmUnit, plus a BOALF-only unit
        boalf = [
            {
                "nationalGridBmUnit": "DRAXX-1",
                "acceptanceNumber": 501,
                "timeFrom": "2026-12-02T14:30:00Z",
                "timeTo": "2026-12-02T15:00:00Z",
                "levelFrom": 320,
                "levelTo": 320,
                "soFlag": False,
            },
            {
                "bmUnit": "T_PEAK-1",
                "nationalGridBmUnit": "PEAK-1",
                "acceptanceNumber": 601,
                "timeFrom": "2026-12-02T14:30:00Z",
                "timeTo": "2026-12-02T15:00:00Z",
                "levelFrom": 150,
                "levelTo": 150,
                "soFlag": False,
            },
        ]
        target = datetime(2026, 12, 2, 14, 45, 0, tzinfo=timezone.utc)
        out = compute_bmu_outputs(pn, boalf, target)
        # DRAXX-1 must merge into T_DRAXX-1 (no duplicate DRAXX-1 key)
        self.assertIn("T_DRAXX-1", out)
        self.assertNotIn("DRAXX-1", out)
        self.assertAlmostEqual(out["T_DRAXX-1"]["fpn_mw"], 500.0)
        self.assertAlmostEqual(out["T_DRAXX-1"]["mw"], 320.0)
        self.assertTrue(out["T_DRAXX-1"]["boalf_active"])
        # BOALF-only unit must have fpn_mw == 0.0 (not equal to mw)
        self.assertIn("T_PEAK-1", out)
        self.assertAlmostEqual(out["T_PEAK-1"]["fpn_mw"], 0.0)
        self.assertAlmostEqual(out["T_PEAK-1"]["mw"], 150.0)

    def test_enrich_dso_regions_no_station_double_count_and_remit_labels(self) -> None:
        # ENTSO-E REMIT cause codes B19 / B20
        self.assertEqual(REMIT_CAUSE_LABELS["B19"], "Planned maintenance")
        self.assertEqual(REMIT_CAUSE_LABELS["B20"], "Shutdown")

        # Cancellation notice must not trigger active warning level
        now = datetime(2026, 12, 2, 17, 30, 0, tzinfo=timezone.utc)
        cancelled = [
            {
                "publishTime": "2026-12-02T17:15:00Z",
                "warningType": "SYSTEM WARNING",
                "warningText": "Electricity Margin Notice has been cancelled and withdrawn",
            }
        ]
        self.assertEqual(classify_neso_warnings(cancelled, now)["level"], 0)

        # Mapped E_* station must NOT be double-counted in embedded_export_mw
        dno_carbon = {"13": {"region_id": 13, "shortname": "London"}}
        stations_live = [
            {
                "id": "london-chp",
                "dno_region_id": 13,
                "mw": 100.0,
                "bmus": [{"bmu_id": "E_LOND-1", "mw": 100.0}],
            }
        ]
        bmu_outputs = {
            "2__C_SUP1": {"mw": -200.0, "ngc_id": "SUP1"},
            "E_LOND-1": {"mw": 100.0, "ngc_id": "LOND-1"},
            "E_UNMAPPED-1": {"mw": 40.0, "ngc_id": "UNMAPPED-1"},
        }
        registry = {
            "bmu_to_gsp": {
                "2__C_SUP1": "_C",
                "E_LOND-1": "_C",
                "E_UNMAPPED-1": "_C",
            },
            "bmu_to_station": {
                "E_LOND-1": "london-chp",
                "LOND-1": "london-chp",
            },
        }
        enriched = enrich_dso_regions(
            dno_carbon,
            bmu_outputs,
            registry["bmu_to_gsp"],
            stations_live,
            total_gb_supply_mw=200.0,
            mapped_station_bmus=set(registry["bmu_to_station"].keys()),
        )
        r13 = enriched["13"]
        self.assertAlmostEqual(r13["tx_generation_mw"], 100.0)
        # Only E_UNMAPPED-1 (40 MW) counts as embedded_export_mw; E_LOND-1 is already in tx_generation_mw
        self.assertAlmostEqual(r13["embedded_export_mw"], 40.0)

    def test_model_validation_cross_checks(self) -> None:
        fuel_mix = {
            "generation": [
                {"fuel_type": "WIND", "mw": 1000.0},
                {"fuel_type": "CCGT", "mw": 500.0},
                {"fuel_type": "SOLAR", "mw": 300.0},
            ],
            "interconnectors": [{"fuel_type": "INTFR", "mw": 200.0}],
        }
        stations = [
            {"id": "w1", "fuel": "WIND", "mw": 900.0},
            {"id": "g1", "fuel": "CCGT", "mw": 450.0},
        ]
        flow_model = {
            "buses": [[-3.5, 56.0], [-2.8, 54.5]],
            "edges": [
                {
                    "id": 10,
                    "u": 0,
                    "v": 1,
                    "kv": 400,
                    "cap_mw": 1000,
                    "u_site": "A",
                    "v_site": "B",
                    "virtual": False,
                }
            ],
        }
        corridor_flows = {"10": 1100.0}
        boundaries = {"B6": {"flow_mw": 1000.0, "limit_mw": 5000.0}}
        gsp_demand = {"G1": 1550.0}

        val = compute_model_validation(
            fuel_mix,
            stations,
            fuel_mix["interconnectors"],
            flow_model,
            corridor_flows,
            boundaries,
            gsp_demand,
        )
        # Solar is excluded from Tx FUELINST total (1000 + 500 = 1500 MW); mapped = 1350 MW -> 90.0%
        self.assertAlmostEqual(val["coverage_pct"], 90.0)
        self.assertAlmostEqual(val["embedded_solar_mw"], 300.0)
        self.assertEqual(val["overloaded_corridors"], 1)
        self.assertEqual(len(val["boundaries"]), 1)
        self.assertEqual(val["boundaries"][0]["id"], "B6")
        self.assertAlmostEqual(val["boundaries"][0]["dc_mw"], 1100.0)
        self.assertAlmostEqual(val["boundaries"][0]["diff_mw"], 100.0)


if __name__ == "__main__":
    unittest.main()
