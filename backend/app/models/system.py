from datetime import datetime

from sqlalchemy import Column, DateTime, Integer, LargeBinary, String

from backend.app.core.database import Base


class MediaFile(Base):
    """Uploaded photos and recordings, for hosts without a permanent disk."""
    __tablename__ = "media_files"

    name = Column(String, primary_key=True)
    content_type = Column(String, nullable=False)
    size = Column(Integer, nullable=False)
    data = Column(LargeBinary, nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)


class RateLimit(Base):
    """Request counters shared by every server instance."""
    __tablename__ = "rate_limits"

    key = Column(String, primary_key=True)
    window_start = Column(Integer, primary_key=True)
    count = Column(Integer, nullable=False, default=1)


class ScheduledJob(Base):
    """When each periodic job last ran, so only one instance runs it when it is due."""
    __tablename__ = "scheduled_jobs"

    name = Column(String, primary_key=True)
    last_run_at = Column(DateTime, nullable=False)
