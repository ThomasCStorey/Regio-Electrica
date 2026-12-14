"""Great Britain electricity settlement date & period utilities.

All settlement dates and periods are computed in Europe/London local time
(GMT/BST), never UTC, cleanly handling:
- Standard days: 48 settlement periods
- Spring forward (clock jumps 01:00 -> 02:00): 46 settlement periods
- Autumn fallback (clock repeats 01:00 -> 02:00): 50 settlement periods

Uses `zoneinfo.ZoneInfo("Europe/London")` on platforms with system tzdata
(Linux/GitHub Actions, macOS, or Windows with `tzdata` installed), with a
stdlib-only UK GMT/BST fallback if Windows lacks system IANA tzdata.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone, tzinfo
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

PERIOD_DURATION_SECONDS = 1800  # 30 minutes


class _UKLondonFallbackTZ(tzinfo):
    """Exact UK statutory GMT/BST tzinfo fallback when system tzdata is absent.

    UK Summer Time (BST, UTC+1) runs from 01:00 UTC on the last Sunday of March
    to 01:00 UTC on the last Sunday of October.
    """

    @staticmethod
    def _last_sunday(year: int, month: int) -> date:
        if month == 12:
            last_day = date(year, 12, 31)
        else:
            last_day = date(year, month + 1, 1) - timedelta(days=1)
        # weekday(): Monday=0 .. Sunday=6
        days_since_sunday = (last_day.weekday() + 1) % 7
        return last_day - timedelta(days=days_since_sunday)

    def _dst_bounds_utc(self, year: int) -> tuple[datetime, datetime]:
        march_sun = self._last_sunday(year, 3)
        oct_sun = self._last_sunday(year, 10)
        start = datetime(march_sun.year, march_sun.month, march_sun.day, 1, 0)
        end = datetime(oct_sun.year, oct_sun.month, oct_sun.day, 1, 0)
        return start, end

    def _is_bst(self, dt: datetime | None) -> bool:
        if dt is None:
            return False
        start_utc, end_utc = self._dst_bounds_utc(dt.year)
        naive = dt.replace(tzinfo=None)
        # Local BST starts at 02:00 (01:00 UTC) on last Sunday of March.
        start_local = start_utc + timedelta(hours=1)
        # Local autumn ambiguity window is [01:00, 02:00) on last Sunday of October:
        # fold=0 is BST (00:00..01:00 UTC), fold=1 is GMT (01:00..02:00 UTC).
        if start_local <= naive < end_utc:
            return True
        if end_utc <= naive < end_utc + timedelta(hours=1):
            return dt.fold == 0
        return False

    def utcoffset(self, dt: datetime | None) -> timedelta:
        return timedelta(hours=1) if self._is_bst(dt) else timedelta(0)

    def dst(self, dt: datetime | None) -> timedelta:
        return timedelta(hours=1) if self._is_bst(dt) else timedelta(0)

    def tzname(self, dt: datetime | None) -> str:
        return "BST" if self._is_bst(dt) else "GMT"

    def fromutc(self, dt: datetime) -> datetime:
        if dt.tzinfo is not self:
            raise ValueError("fromutc: dt.tzinfo is not self")
        naive_utc = dt.replace(tzinfo=None)
        start_utc, end_utc = self._dst_bounds_utc(naive_utc.year)
        if start_utc <= naive_utc < end_utc:
            return (naive_utc + timedelta(hours=1)).replace(tzinfo=self, fold=0)
        # In the repeated local hour [01:00, 02:00) GMT (which is [01:00, 02:00) UTC),
        # mark fold=1 to match ZoneInfo semantics.
        fold = 1 if end_utc <= naive_utc < end_utc + timedelta(hours=1) else 0
        return naive_utc.replace(tzinfo=self, fold=fold)


try:
    LONDON_TZ: tzinfo = ZoneInfo("Europe/London")
except ZoneInfoNotFoundError:
    LONDON_TZ = _UKLondonFallbackTZ()


def _parse_date(value: str | date) -> date:
    if isinstance(value, datetime):
        if value.tzinfo is not None and value.utcoffset() is not None:
            return value.astimezone(LONDON_TZ).date()
        return value.date()
    if isinstance(value, date):
        return value
    return date.fromisoformat(value)


def _london_midnight_utc(settlement_date: date) -> datetime:
    """Return the exact UTC instant corresponding to 00:00 Europe/London."""
    local_midnight = datetime(
        settlement_date.year,
        settlement_date.month,
        settlement_date.day,
        0,
        0,
        0,
        tzinfo=LONDON_TZ,
        fold=0,
    )
    return local_midnight.astimezone(timezone.utc)


def periods_in_day(settlement_date: str | date) -> int:
    """Return the number of 30-minute settlement periods on a GB date (46, 48, or 50)."""
    day = _parse_date(settlement_date)
    start_utc = _london_midnight_utc(day)
    next_start_utc = _london_midnight_utc(day + timedelta(days=1))
    total_seconds = int((next_start_utc - start_utc).total_seconds())
    return total_seconds // PERIOD_DURATION_SECONDS


def utc_to_settlement(dt_utc: datetime) -> tuple[str, int]:
    """Convert an aware UTC datetime into GB (settlement_date, settlement_period).

    Returns:
        Tuple of ("YYYY-MM-DD", period_int) where period_int is 1..46/48/50.
    """
    if dt_utc.tzinfo is None or dt_utc.utcoffset() is None:
        raise ValueError("dt_utc must be timezone-aware (UTC).")

    utc_instant = dt_utc.astimezone(timezone.utc)
    london_dt = utc_instant.astimezone(LONDON_TZ)
    settlement_day = london_dt.date()

    day_start_utc = _london_midnight_utc(settlement_day)
    elapsed_seconds = int((utc_instant - day_start_utc).total_seconds())
    period = (elapsed_seconds // PERIOD_DURATION_SECONDS) + 1
    return settlement_day.isoformat(), period


def settlement_period_window(
    settlement_date: str | date, settlement_period: int
) -> tuple[datetime, datetime]:
    """Return the UTC [start, end) window for a GB settlement date & period."""
    day = _parse_date(settlement_date)
    max_periods = periods_in_day(day)
    if not (1 <= settlement_period <= max_periods):
        raise ValueError(
            f"Settlement period {settlement_period} out of range for "
            f"{day.isoformat()} (valid: 1..{max_periods})."
        )

    day_start_utc = _london_midnight_utc(day)
    start_utc = day_start_utc + timedelta(
        seconds=(settlement_period - 1) * PERIOD_DURATION_SECONDS
    )
    end_utc = start_utc + timedelta(seconds=PERIOD_DURATION_SECONDS)
    return start_utc, end_utc


def previous_settlement_period(
    settlement_date: str | date, settlement_period: int
) -> tuple[str, int]:
    """Return the immediately preceding GB (settlement_date, settlement_period)."""
    start_utc, _ = settlement_period_window(settlement_date, settlement_period)
    return utc_to_settlement(start_utc - timedelta(seconds=1))
