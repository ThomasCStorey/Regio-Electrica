"""Unit tests for Phase 0 (GB PV_Live solar folding + 24h daily demand backfill)
and Phase 1 (Keyless European Energy-Charts parsers).
"""

from __future__ import annotations

import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from scripts.fetch_europe import (  # noqa: E402
    CBPF_HUB_COUNTRIES,
    parse_ec_cbpf_payload,
    parse_ec_price_payload,
    parse_ec_public_power_payload,
)
from scripts.fetch_grid import (  # noqa: E402
    build_fuel_mix,
    update_rolling_history,
)


class SolarAndEuropeTests(unittest.TestCase):
    def test_pvlive_solar_folds_into_gb_generation_and_renewables(self) -> None:
        raw_outturn = [
            {"fuelType": "WIND", "currentUsage": 6000.0},
            {"fuelType": "CCGT", "currentUsage": 10000.0},
            {"fuelType": "NUCLEAR", "currentUsage": 2000.0},
        ]
        mix = build_fuel_mix(raw_outturn, embedded_solar_mw=2000.0)
        summary = mix["summary"]
        # Gross generation = 6000 + 10000 + 2000 + 2000 (solar) = 20,000 MW
        self.assertEqual(summary["total_generation_mw"], 20000.0)
        self.assertEqual(summary["renewable_mw"], 8000.0)
        self.assertEqual(summary["renewable_pct"], 40.0)
        self.assertEqual(summary["low_carbon_mw"], 10000.0)
        self.assertEqual(summary["low_carbon_pct"], 50.0)

        by_ft = {r["fuel_type"]: r for r in mix["generation"]}
        self.assertIn("SOLAR", by_ft)
        self.assertEqual(by_ft["SOLAR"]["mw"], 2000.0)
        self.assertEqual(by_ft["SOLAR"]["pct"], 10.0)

    def test_24h_demand_and_solar_backfill_populates_immediately(self) -> None:
        now = datetime(2026, 12, 3, 13, 30, 0, tzinfo=timezone.utc)
        demand_24h = {
            "2026-12-03T12:00:00Z": {"indo_mw": 35000.0, "itsdo_mw": 36000.0, "sp": 25},
            "2026-12-03T12:30:00Z": {"indo_mw": 36000.0, "itsdo_mw": 37000.0, "sp": 26},
        }
        fuelhh_24h = {
            "2026-12-03T12:00:00Z": {"supply_mw": 35200.0, "wind_mw": 9000.0},
            "2026-12-03T12:30:00Z": {"supply_mw": 36100.0, "wind_mw": 9500.0},
        }
        solar_24h = {
            "2026-12-03T12:00:00Z": 3000.0,
            "2026-12-03T12:30:00Z": 2800.0,
        }
        snap = {
            "updated_utc": "2026-12-03T13:30:00Z",
            "settlement_period": 28,
            "system": {"gb_demand_mw": 40000.0, "indo_demand_mw": 37500.0, "embedded_solar_mw": 2500.0},
            "fuel_mix": {
                "summary": {"total_supply_mw": 40200.0, "total_generation_mw": 36000.0, "net_interconnector_mw": 4200.0},
                "generation": [{"fuel_type": "WIND", "mw": 10000.0}, {"fuel_type": "SOLAR", "mw": 2500.0}],
            },
        }
        hist = update_rolling_history(
            None, snap, now, demand_24h=demand_24h, fuelhh_24h=fuelhh_24h, solar_24h=solar_24h
        )
        self.assertEqual(len(hist["points"]), 3)
        # 12:00 point: true GB demand = 35000 + 3000 = 38000 MW
        self.assertEqual(hist["points"][0]["demand_mw"], 38000.0)
        self.assertEqual(hist["points"][0]["solar_mw"], 3000.0)
        self.assertEqual(hist["points"][0]["wind_mw"], 9000.0)
        # Latest live point appended cleanly
        self.assertEqual(hist["points"][-1]["demand_mw"], 40000.0)

    def test_energy_charts_price_power_and_cbpf_parsers(self) -> None:
        now_ts = 1796305200
        price_payload = {
            "unix_seconds": [now_ts - 3600, now_ts, now_ts + 3600],
            "price": [95.5, 112.4, 140.0],
        }
        price, iso = parse_ec_price_payload(price_payload, now_ts)
        self.assertEqual(price, 112.4)
        self.assertIsNotNone(iso)

        power_payload = {
            "unix_seconds": [now_ts - 900, now_ts],
            "production_types": [
                {"name": "Load", "data": [50000.0, 52000.0]},
                {"name": "Cross border electricity trading", "data": [-2000.0, -3000.0]},
                {"name": "Nuclear", "data": [30000.0, 30000.0]},
                {"name": "Wind onshore", "data": [10000.0, 10000.0]},
                {"name": "Fossil gas", "data": [10000.0, 10000.0]},
                {"name": "Hydro pumped storage consumption", "data": [-500.0, -400.0]},
            ],
        }
        parsed = parse_ec_public_power_payload(power_payload, now_ts)
        self.assertIsNotNone(parsed)
        # Load & cross-border must NOT be counted as generation: 30000 + 10000 + 10000 = 50000 MW
        self.assertEqual(parsed["generation_mw"], 50000.0)
        self.assertEqual(parsed["load_mw"], 52000.0)
        # Net trade -3000 (export) -> net_balance_mw = +3000 MW exporter
        self.assertEqual(parsed["net_balance_mw"], 3000.0)
        self.assertEqual(parsed["low_carbon_pct"], 80.0)
        self.assertEqual(parsed["renewable_pct"], 20.0)
        # Weighted CO2 = (30000*12 + 10000*11 + 10000*490) / 50000 = 107.4 -> 107 g
        self.assertEqual(parsed["carbon_gco2_kwh"], 107)

        cbpf_payload = {
            "unix_seconds": [now_ts - 900, now_ts],
            "countries": [
                {"name": "France", "data": [1.25, 1.5]},
                {"name": "Netherlands", "data": [-0.8, -0.6]},
                {"name": "sum", "data": [0.45, 0.9]},
            ],
        }
        flows = parse_ec_cbpf_payload("de", cbpf_payload, now_ts)
        self.assertEqual(flows["fr"], 1500.0)
        self.assertEqual(flows["nl"], -600.0)
        self.assertNotIn("sum", flows)

    def test_europe_pumped_storage_missing_load_and_croatia_hub(self) -> None:
        self.assertIn("hr", CBPF_HUB_COUNTRIES)

        now_ts = 1796305200
        # Poland-style payload: omits "Load", includes positive "Hydro pumped storage"
        payload = {
            "unix_seconds": [now_ts - 900, now_ts],
            "production_types": [
                {"name": "Cross border electricity trading", "data": [1000.0, 1000.0]},  # +1000 import -> net_balance = -1000
                {"name": "Wind onshore", "data": [4000.0, 4000.0]},
                {"name": "Hydro pumped storage", "data": [1000.0, 1000.0]},
                {"name": "Fossil hard coal", "data": [5000.0, 5000.0]},
            ],
        }
        parsed = parse_ec_public_power_payload(payload, now_ts)
        self.assertIsNotNone(parsed)
        self.assertEqual(parsed["generation_mw"], 10000.0)
        # net_balance = -1000 (importing 1000 MW), so inferred load = 10000 - (-1000) = 11000 MW
        self.assertEqual(parsed["net_balance_mw"], -1000.0)
        self.assertEqual(parsed["load_mw"], 11000.0)
        # Hydro pumped storage classified as STORAGE (not renewable): renewable_pct = 4000 / 10000 = 40%
        by_fuel = {f["fuel"]: f["mw"] for f in parsed["fuels"]}
        self.assertIn("STORAGE", by_fuel)
        self.assertEqual(by_fuel["STORAGE"], 1000.0)
        self.assertEqual(parsed["renewable_pct"], 40.0)


if __name__ == "__main__":
    unittest.main()
