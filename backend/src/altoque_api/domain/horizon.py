from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from altoque_api.schemas.catalog import AnalysisStatus, LotStatus

HORIZON_DAYS = 3
LIMA_FIXED_OFFSET = timezone(timedelta(hours=-5))


def get_lima_today() -> date:
    """Return current local date in America/Lima (UTC-5 without DST)."""
    try:
        tz = ZoneInfo("America/Lima")
    except ZoneInfoNotFoundError:
        tz = LIMA_FIXED_OFFSET
    return datetime.now(tz).date()


def classify_lot_analysis_status(
    *,
    status: LotStatus,
    expires_at: date,
    as_of: date,
) -> AnalysisStatus:
    """Classify lot eligibility for the fixed D+1..D+3 horizon at America/Lima day close."""
    if status == "expired" or expires_at <= as_of:
        return "expired"
    if status in ("unfit", "withdrawn"):
        return "unfit"
    horizon_end = as_of + timedelta(days=HORIZON_DAYS)
    if expires_at <= horizon_end:
        return "in_horizon"
    return "outside_horizon"
