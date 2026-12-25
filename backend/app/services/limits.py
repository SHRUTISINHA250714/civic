"""Request limits and periodic jobs, both coordinated through the database so they hold across server instances."""
import time
from datetime import datetime, timedelta

from fastapi import HTTPException, Request
from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from backend.app.core.config import ON_VERCEL
from backend.app.models.system import RateLimit, ScheduledJob


def client_ip(request: Request) -> str:
    # Vercel sets this header itself, so a caller cannot forge it. Elsewhere it is not trustworthy.
    if ON_VERCEL:
        return request.headers.get("x-real-ip") or "unknown"
    return request.client.host if request.client else "unknown"


def rate_limit(db: Session, key: str, limit: int, seconds: int) -> None:
    """Counts one request against `key`; raises 429 when more than `limit` arrive per window."""
    now = int(time.time())
    window = now - now % seconds
    statement = insert(RateLimit).values(key=key, window_start=window, count=1)
    count = db.execute(statement.on_conflict_do_update(
        index_elements=[RateLimit.key, RateLimit.window_start], set_={"count": RateLimit.count + 1},
    ).returning(RateLimit.count)).scalar_one()
    if count == 1:
        db.execute(text("DELETE FROM rate_limits WHERE window_start < :old"), {"old": now - 2 * 86400})
    db.commit()
    if count > limit:
        wait = window + seconds - now
        raise HTTPException(
            status_code=429,
            detail=f"Too many requests. Please try again in {max(1, round(wait / 60))} minute(s).",
            headers={"Retry-After": str(wait)},
        )


def claim_job(db: Session, name: str, every: timedelta) -> bool:
    """True for exactly one caller when job `name` has not run within `every`."""
    now = datetime.utcnow()
    statement = insert(ScheduledJob).values(name=name, last_run_at=now)
    claimed = db.execute(statement.on_conflict_do_update(
        index_elements=[ScheduledJob.name], set_={"last_run_at": now},
        where=ScheduledJob.last_run_at < now - every,
    ).returning(ScheduledJob.name)).first()
    db.commit()
    return claimed is not None
