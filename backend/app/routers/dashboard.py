"""
Dashboard figures. Each endpoint asks the database for grouped totals in a handful of
queries; counting one status at a time took dozens of round trips.
"""
import secrets
from collections import Counter, defaultdict
from datetime import datetime, timedelta
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy import and_, func
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.database import get_db
from backend.app.models.complaint import (
    AIPrediction, Complaint, ComplaintCategory, ComplaintEvidenceCheck,
)
from backend.app.models.department import Department
from backend.app.models.user import Officer, Role, User
from backend.app.routers.deps import get_current_active_user, get_current_admin
from backend.app.services import predictive
from backend.app.services.limits import claim_job
from backend.app.services.sla import update_all_sla_statuses

router = APIRouter(prefix="/dashboard", tags=["Dashboard"])

OPEN = ["Registered", "Accepted", "In Progress", "Reopened"]
SLA_CHECK_EVERY = timedelta(minutes=15)


def refresh_sla_if_due(db: Session) -> None:
    """Keeps deadlines and escalations current without a separate worker process."""
    if claim_job(db, "sla_check", SLA_CHECK_EVERY):
        update_all_sla_statuses(db)


def _is_overdue():
    return and_(Complaint.status.in_(OPEN), Complaint.sla_deadline < datetime.utcnow())


def _status_counts(db: Session, *where) -> Counter:
    return Counter(dict(
        db.query(Complaint.status, func.count(Complaint.id)).filter(*where).group_by(Complaint.status).all()
    ))


@router.get("/citizen", response_model=Dict[str, Any])
def get_citizen_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    if current_user.role.name != "Citizen":
        raise HTTPException(status_code=403, detail="Citizen role required")
    refresh_sla_if_due(db)
    counts = _status_counts(db, Complaint.citizen_id == current_user.id)
    return {
        "total_complaints":    sum(counts.values()),
        "active_complaints":   sum(counts[s] for s in OPEN),
        "resolved_complaints": counts["Resolved"],
        "closed_complaints":   counts["Closed"],
        "pending_complaints":  counts["Registered"] + counts["Accepted"],
        "reopened_complaints": counts["Reopened"],
    }


@router.get("/officer", response_model=Dict[str, Any])
def get_officer_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    if current_user.role.name != "Officer":
        raise HTTPException(status_code=403, detail="Officer role required")
    officer_id = db.query(Officer.id).filter(Officer.user_id == current_user.id).scalar()
    if not officer_id:
        raise HTTPException(status_code=400, detail="Officer profile not found")
    refresh_sla_if_due(db)

    mine = Complaint.assigned_officer_id == officer_id
    counts = _status_counts(db, mine)
    overdue, warning = db.query(
        func.count(Complaint.id).filter(_is_overdue()),
        func.count(Complaint.id).filter(
            Complaint.status.in_(OPEN), Complaint.sla_status == "Warning", ~_is_overdue()),
    ).filter(mine).one()
    return {
        "total_assigned": sum(counts.values()),
        "pending":        counts["Registered"],
        "accepted":       counts["Accepted"],
        "in_progress":    counts["In Progress"],
        "resolved":       counts["Resolved"],
        "closed":         counts["Closed"],
        "reopened":       counts["Reopened"],
        "sla_warning":    warning,
        "sla_breached":   overdue,
    }


@router.get("/admin", response_model=Dict[str, Any])
def get_admin_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    refresh_sla_if_due(db)
    users = dict(db.query(Role.name, func.count(User.id)).join(User).group_by(Role.name).all())
    counts = _status_counts(db)

    # ── Categories, departments and deadlines ─────────────────────────────────
    per_category = db.query(
        ComplaintCategory.name, Department.code, func.count(Complaint.id),
        func.count(Complaint.id).filter(_is_overdue()),
        func.coalesce(func.sum(Complaint.reopen_count), 0),
    ).join(Department, ComplaintCategory.department_id == Department.id)\
     .outerjoin(Complaint, Complaint.category_id == ComplaintCategory.id)\
     .group_by(ComplaintCategory.name, Department.code).all()
    departments, overdue_by_department, reopened_by_department = Counter(), Counter(), Counter()
    for _, code, total, overdue, reopened in per_category:
        departments[code] += total
        overdue_by_department[code] += overdue
        reopened_by_department[code] += int(reopened)

    overdue, warning, escalated = db.query(
        func.count(Complaint.id).filter(_is_overdue()),
        func.count(Complaint.id).filter(
            Complaint.status.in_(OPEN), Complaint.sla_status == "Warning", ~_is_overdue()),
        func.count(Complaint.id).filter(Complaint.status.in_(OPEN), Complaint.is_escalated.is_(True)),
    ).one()
    active = sum(counts[s] for s in OPEN)

    # ── Officers ──────────────────────────────────────────────────────────────
    officers = db.query(
        Officer.id, User.name, Department.code, Officer.status,
        func.count(Complaint.id).filter(Complaint.status.in_(OPEN)),
        func.count(Complaint.id).filter(Complaint.status.in_(["Resolved", "Closed"])),
        func.count(Complaint.id).filter(_is_overdue()),
    ).join(User, Officer.user_id == User.id).join(Department, Officer.department_id == Department.id)\
     .outerjoin(Complaint, Complaint.assigned_officer_id == Officer.id)\
     .group_by(Officer.id, User.name, Department.code, Officer.status).order_by(User.name).all()

    # ── AI and evidence ───────────────────────────────────────────────────────
    predictions, category_conf, priority_conf, voice = db.query(
        func.count(AIPrediction.id), func.avg(AIPrediction.category_confidence),
        func.avg(AIPrediction.priority_confidence),
        func.count(AIPrediction.id).filter(AIPrediction.transcription_used.is_(True)),
    ).one()
    trust = dict(db.query(ComplaintEvidenceCheck.trust_level, func.count(ComplaintEvidenceCheck.id))
                 .group_by(ComplaintEvidenceCheck.trust_level).all())
    average_trust = db.query(func.avg(ComplaintEvidenceCheck.trust_score)).scalar()

    # ── Map: every complaint that is not closed (newest 1,000) ────────────────
    points = db.query(
        Complaint.id, Complaint.location_latitude, Complaint.location_longitude, Complaint.status,
        Complaint.priority, Complaint.impact_count, Complaint.location_address, Complaint.created_at,
        func.left(Complaint.description, 80).label("title"), ComplaintCategory.name.label("category"),
        Department.code.label("department"),
    ).join(ComplaintCategory, Complaint.category_id == ComplaintCategory.id)\
     .join(Department, ComplaintCategory.department_id == Department.id)\
     .filter(Complaint.status != "Closed").order_by(Complaint.created_at.desc()).limit(1000).all()

    return {
        "users": {
            "total": sum(users.values()), "citizens": users.get("Citizen", 0), "officers": users.get("Officer", 0),
        },
        "complaints": {
            "total":       sum(counts.values()),
            "open":        active,
            "registered":  counts["Registered"],
            "accepted":    counts["Accepted"],
            "in_progress": counts["In Progress"],
            "resolved":    counts["Resolved"],
            "closed":      counts["Closed"],
            "reopened":    counts["Reopened"],
        },
        "category_distribution":   {name: total for name, _, total, _, _ in per_category if total},
        "department_distribution": dict(departments),
        "officer_statistics": [
            {"id": oid, "name": name, "department": code, "status": status,
             "active_load": load, "completed": completed, "sla_breached": late}
            for oid, name, code, status, load, completed, late in officers
        ],
        "sla_monitoring": {
            "sla_normal":           active - overdue - warning,
            "sla_warning":          warning,
            "sla_breached":         overdue,
            "escalated":            escalated,
            "compliance_percent":   round((active - overdue) / active * 100, 1) if active else 100.0,
            "breach_by_department": dict(overdue_by_department),
            "reopened_by_department": dict(reopened_by_department),
        },
        "ai_monitoring": {
            "total_predictions":           predictions,
            "average_category_confidence": round(category_conf or 0, 4),
            "average_priority_confidence": round(priority_conf or 0, 4),
            "voice_intake_count":          voice,
        },
        "evidence_trust": {
            "total_checks":    sum(trust.values()),
            "high":            trust.get("High", 0),
            "medium":          trust.get("Medium", 0),
            "low":             trust.get("Low", 0),
            "suspicious":      trust.get("Suspicious", 0),
            "avg_trust_score": round(average_trust or 0, 2),
        },
        "gis_hotspots": [
            {"id": p.id, "lat": p.location_latitude, "lon": p.location_longitude, "status": p.status,
             "priority": p.priority, "category": p.category, "department": p.department,
             "impact_count": p.impact_count or 1, "title": p.title or f"Complaint #{p.id}",
             "location_address": p.location_address or "Pinned on the map",
             "created_at": p.created_at.isoformat() if p.created_at else None}
            for p in points
        ],
        "current_hotspots": _hotspots([p for p in points if p.status in OPEN]),
    }


def _hotspots(points) -> list:
    """Groups open complaints into ~1 km squares; two or more in a square make a hotspot."""
    cells = defaultdict(list)
    for p in points:
        cells[(round(p.location_latitude, 2), round(p.location_longitude, 2))].append(p)

    hotspots = []
    for group in cells.values():
        if len(group) < 2:
            continue
        # Named after a ward only when most of its addresses agree.
        wards = Counter(w["ward"] for w in (predictive.find_ward(p.location_address) for p in group) if w)
        ward, mentions = wards.most_common(1)[0] if wards else (None, 0)
        top = Counter((p.category, p.department) for p in group).most_common(1)[0][0]
        reports = sum(p.impact_count or 1 for p in group)
        lat = sum(p.location_latitude for p in group) / len(group)
        lon = sum(p.location_longitude for p in group) / len(group)
        hotspots.append({
            "name": ward if mentions * 2 > len(group) else f"Near {lat:.3f}, {lon:.3f}",
            "lat": round(lat, 6), "lon": round(lon, 6),
            "active_complaint_count": len(group), "total_impact_count": reports,
            "top_category": top[0], "department": top[1],
        })
    hotspots.sort(key=lambda h: h["total_impact_count"], reverse=True)
    for h in hotspots:
        h["intensity_score"] = round(100 * h["total_impact_count"] / hotspots[0]["total_impact_count"])
    return hotspots[:20]


@router.post("/admin/run-sla-check")
def run_sla_check(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    """Runs the deadline check now instead of waiting for the next automatic one."""
    updated = update_all_sla_statuses(db)
    return {"message": f"SLA check complete. {updated} change(s) made."}


@router.get("/cron/sla-check", include_in_schema=False)
def scheduled_sla_check(authorization: Optional[str] = Header(None), db: Session = Depends(get_db)):
    """Called by the hosting platform's scheduler, so deadlines are checked even when nobody signs in."""
    expected = f"Bearer {settings.CRON_SECRET or ''}"
    if not settings.CRON_SECRET or not secrets.compare_digest((authorization or "").encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="Not authorised")
    return {"updated": update_all_sla_statuses(db)}
