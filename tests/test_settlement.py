"""Unit tests for GB Europe/London settlement date & period calculations."""

from __future__ import annotations

import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from scripts.utils.settlement import (  # noqa: E402
    periods_in_day,
    previous_settlement_period,
    settlement_period_window,
    utc_to_settlement,
)


class SettlementPeriodTests(unittest.TestCase):
    def test_standard_gmt_day_48_periods(self) -> None:
        self.assertEqual(periods_in_day("2026-01-15"), 48)
        self.assertEqual(
            utc_to_settlement(datetime(2026, 1, 15, 0, 0, tzinfo=timezone.utc)),
            ("2026-01-15", 1),
        )
        self.assertEqual(
            utc_to_settlement(datetime(2026, 1, 15, 12, 15, tzinfo=timezone.utc)),
            ("2026-01-15", 25),
        )
        self.assertEqual(
            utc_to_settlement(datetime(2026, 1, 15, 23, 59, tzinfo=timezone.utc)),
            ("2026-01-15", 48),
        )

    def test_standard_bst_day_48_periods(self) -> None:
        # In BST (UTC+1), GB settlement day starts at 23:00 UTC on the previous calendar day.
        self.assertEqual(periods_in_day("2026-07-15"), 48)
        self.assertEqual(
            utc_to_settlement(datetime(2026, 7, 14, 23, 0, tzinfo=timezone.utc)),
            ("2026-07-15", 1),
        )
        self.assertEqual(
            utc_to_settlement(datetime(2026, 7, 15, 0, 0, tzinfo=timezone.utc)),
            ("2026-07-15", 3),
        )
        self.assertEqual(
            utc_to_settlement(datetime(2026, 7, 15, 22, 59, tzinfo=timezone.utc)),
            ("2026-07-15", 48),
        )
        self.assertEqual(
            utc_to_settlement(datetime(2026, 7, 15, 23, 0, tzinfo=timezone.utc)),
            ("2026-07-16", 1),
        )

    def test_spring_forward_46_periods(self) -> None:
        # 2026-03-29: clocks jump from 01:00 GMT to 02:00 BST -> 46 settlement periods.
        day = "2026-03-29"
        self.assertEqual(periods_in_day(day), 46)

        cases = [
            (datetime(2026, 3, 29, 0, 0, tzinfo=timezone.utc), (day, 1)),
            (datetime(2026, 3, 29, 0, 30, tzinfo=timezone.utc), (day, 2)),
            # 01:00 UTC is 02:00 BST -> SP 3 (no gap in period numbering)
            (datetime(2026, 3, 29, 1, 0, tzinfo=timezone.utc), (day, 3)),
            (datetime(2026, 3, 29, 22, 30, tzinfo=timezone.utc), (day, 46)),
            # 23:00 UTC is 00:00 BST on 2026-03-30 -> SP 1 of next day
            (datetime(2026, 3, 29, 23, 0, tzinfo=timezone.utc), ("2026-03-30", 1)),
        ]
        for dt_utc, expected in cases:
            with self.subTest(dt_utc=dt_utc.isoformat()):
                self.assertEqual(utc_to_settlement(dt_utc), expected)

        # Round-trip all 46 periods
        for sp in range(1, 47):
            start_utc, end_utc = settlement_period_window(day, sp)
            self.assertEqual((end_utc - start_utc).total_seconds(), 1800)
            self.assertEqual(utc_to_settlement(start_utc), (day, sp))

        with self.assertRaises(ValueError):
            settlement_period_window(day, 47)

    def test_autumn_fallback_50_periods(self) -> None:
        # 2026-10-25: clocks repeat 01:00-02:00 -> 50 settlement periods.
        day = "2026-10-25"
        self.assertEqual(periods_in_day(day), 50)

        cases = [
            # 23:00 UTC Oct 24 = 00:00 BST Oct 25 -> SP 1
            (datetime(2026, 10, 24, 23, 0, tzinfo=timezone.utc), (day, 1)),
            (datetime(2026, 10, 24, 23, 30, tzinfo=timezone.utc), (day, 2)),
            # First 01:00 (BST) = 00:00 UTC -> SP 3, 00:30 UTC -> SP 4
            (datetime(2026, 10, 25, 0, 0, tzinfo=timezone.utc), (day, 3)),
            (datetime(2026, 10, 25, 0, 30, tzinfo=timezone.utc), (day, 4)),
            # Second 01:00 (GMT) = 01:00 UTC -> SP 5, 01:30 UTC -> SP 6
            (datetime(2026, 10, 25, 1, 0, tzinfo=timezone.utc), (day, 5)),
            (datetime(2026, 10, 25, 1, 30, tzinfo=timezone.utc), (day, 6)),
            # 02:00 GMT = 02:00 UTC -> SP 7
            (datetime(2026, 10, 25, 2, 0, tzinfo=timezone.utc), (day, 7)),
            # 23:30 GMT = 23:30 UTC -> SP 50
            (datetime(2026, 10, 25, 23, 30, tzinfo=timezone.utc), (day, 50)),
            # 00:00 GMT Oct 26 -> SP 1
            (datetime(2026, 10, 26, 0, 0, tzinfo=timezone.utc), ("2026-10-26", 1)),
        ]
        for dt_utc, expected in cases:
            with self.subTest(dt_utc=dt_utc.isoformat()):
                self.assertEqual(utc_to_settlement(dt_utc), expected)

        # Round-trip all 50 periods
        for sp in range(1, 51):
            start_utc, end_utc = settlement_period_window(day, sp)
            self.assertEqual((end_utc - start_utc).total_seconds(), 1800)
            self.assertEqual(utc_to_settlement(start_utc), (day, sp))

        with self.assertRaises(ValueError):
            settlement_period_window(day, 51)

    def test_previous_settlement_period_across_dst_boundaries(self) -> None:
        self.assertEqual(previous_settlement_period("2026-03-30", 1), ("2026-03-29", 46))
        self.assertEqual(previous_settlement_period("2026-10-26", 1), ("2026-10-25", 50))
        self.assertEqual(previous_settlement_period("2026-01-15", 1), ("2026-01-14", 48))

    def test_naive_datetime_rejected(self) -> None:
        with self.assertRaises(ValueError):
            utc_to_settlement(datetime(2026, 1, 15, 12, 0))


if __name__ == "__main__":
    unittest.main()
