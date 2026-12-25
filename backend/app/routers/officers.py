from collections import Counter

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload
from typing import Dict, List, Tuple

from backend.app.core.database import get_db
from backend.app.models.user import User, Officer, Role
from backend.app.models.department import Department
from backend.app.models.complaint import Complaint, ComplaintCategory, ComplaintStatusHistory, Notification
from backend.app.core.security import get_password_hash
from backend.app.schemas.user import OfficerCreate, OfficerResponse, UserResponse
from backend.app.schemas.department import DepartmentResponse, ComplaintCategoryResponse, RoutingRuleUpdate
from backend.app.routers.deps import get_current_admin

router = APIRouter(prefix="/admin-control", tags=["Admin Control"])

@router.get("/departments", response_model=List[DepartmentResponse])
def list_departments(db: Session = Depends(get_db), current_user: User = Depends(get_current_admin)):
    return db.query(Department).all()

@router.get("/categories", response_model=List[ComplaintCategoryResponse])
def list_categories(db: Session = Depends(get_db), current_user: User = Depends(get_current_admin)):
    categories = db.query(ComplaintCategory).options(joinedload(ComplaintCategory.department)).order_by(ComplaintCategory.name).all()
    res = []
    for cat in categories:
        res.append({
            "id": cat.id,
            "name": cat.name,
            "department_id": cat.department_id,
            "department_name": cat.department.name,
            "default_priority": cat.default_priority,
            "is_active": cat.is_active,
            "created_at": cat.created_at
        })
    return res

@router.put("/categories/{id}/routing", response_model=ComplaintCategoryResponse)
def update_routing_rule(
    id: int,
    rule_in: RoutingRuleUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    cat = db.query(ComplaintCategory).filter(ComplaintCategory.id == id).first()
    if not cat:
        raise HTTPException(status_code=404, detail="Complaint category not found")
        
    dept = db.query(Department).filter(Department.id == rule_in.department_id).first()
    if not dept:
        raise HTTPException(status_code=400, detail="Department not found")
        
    cat.department_id = rule_in.department_id
    if rule_in.default_priority:
        cat.default_priority = rule_in.default_priority
        
    db.commit()
    db.refresh(cat)
    
    return {
        "id": cat.id,
        "name": cat.name,
        "department_id": cat.department_id,
        "department_name": cat.department.name,
        "default_priority": cat.default_priority,
        "is_active": cat.is_active,
        "created_at": cat.created_at
    }

@router.get("/officers", response_model=List[OfficerResponse])
def list_officers(db: Session = Depends(get_db), current_user: User = Depends(get_current_admin)):
    officers = db.query(Officer).options(joinedload(Officer.user), joinedload(Officer.department)).all()
    return [_officer_response(off) for off in officers]


def _officer_response(off: Officer) -> dict:
    return {
        "id": off.id,
        "user_id": off.user_id,
        "user": {"name": off.user.name, "email": off.user.email, "phone": off.user.phone},
        "department_id": off.department_id,
        "department_name": off.department.name,
        "status": off.status,
    }


@router.post("/officers", response_model=OfficerResponse, status_code=201)
def create_officer(officer_in: OfficerCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_admin)):
    email = officer_in.email.strip().lower()
    if db.query(User.id).filter(func.lower(User.email) == email).first():
        raise HTTPException(status_code=400, detail="Email already registered")
    if not db.get(Department, officer_in.department_id):
        raise HTTPException(status_code=400, detail="Department not found")
    user = User(
        name=officer_in.name, email=email, phone=officer_in.phone, status="Active",
        hashed_password=get_password_hash(officer_in.password),
        role=db.query(Role).filter(Role.name == "Officer").one(),
    )
    officer = Officer(user=user, department_id=officer_in.department_id, status="On Duty")
    db.add(officer)
    db.commit()
    return _officer_response(officer)

@router.put("/officers/{id}/status")
def update_officer_status(
    id: int,
    status_update: Dict[str, str],
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    off = db.query(Officer).filter(Officer.id == id).first()
    if not off:
        raise HTTPException(status_code=404, detail="Officer profile not found")
        
    new_status = status_update.get("status")
    if not new_status or new_status not in ["On Duty", "Active", "Inactive"]:
        raise HTTPException(status_code=400, detail="Invalid status value. Must be 'On Duty', 'Active', or 'Inactive'.")
        
    off.status = new_status
    message = f"Officer status updated to '{new_status}' successfully."
    if new_status == "Inactive":
        moved, left = hand_over(db, off, current_user)
        if moved:
            message += f" {moved} open complaint(s) moved to other officers."
        if left:
            message += f" {left} open complaint(s) have no other officer on duty in this department."
    db.commit()
    return {"message": message}


def hand_over(db: Session, officer: Officer, admin: User) -> Tuple[int, int]:
    """Shares an officer's open complaints among on-duty colleagues. Returns (moved, left behind)."""
    open_statuses = ["Registered", "Accepted", "In Progress", "Reopened"]
    complaints = db.query(Complaint).filter(
        Complaint.assigned_officer_id == officer.id, Complaint.status.in_(open_statuses)).order_by(Complaint.id).all()
    colleagues = db.query(Officer).options(joinedload(Officer.user)).filter(
        Officer.department_id == officer.department_id, Officer.status == "On Duty", Officer.id != officer.id).all()
    if not colleagues:
        return 0, len(complaints)
    load = {c.id: 0 for c in colleagues}
    load.update(db.query(Complaint.assigned_officer_id, func.count(Complaint.id)).filter(
        Complaint.assigned_officer_id.in_(list(load)), Complaint.status.in_(open_statuses),
    ).group_by(Complaint.assigned_officer_id).all())
    received = Counter()
    for complaint in complaints:
        colleague = min(colleagues, key=lambda c: load[c.id])
        complaint.assigned_officer_id = colleague.id
        load[colleague.id] += 1
        received[colleague.user_id] += 1
        db.add(ComplaintStatusHistory(complaint_id=complaint.id, status=complaint.status, changed_by_user_id=admin.id,
                                      remarks=f"Reassigned to Officer {colleague.user.name}."))
    for user_id, count in received.items():
        db.add(Notification(user_id=user_id, message=f"{count} open complaint(s) were handed over to you from another officer."))
    return len(complaints), 0

@router.get("/citizens", response_model=List[UserResponse])
def list_citizens(db: Session = Depends(get_db), current_user: User = Depends(get_current_admin)):
    return db.query(User).options(joinedload(User.role)).join(Role).filter(Role.name == "Citizen").order_by(User.created_at.desc()).limit(500).all()

@router.put("/citizens/{id}/status")
def update_citizen_status(
    id: int,
    status_update: Dict[str, str],
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_admin)
):
    citizen = db.query(User).join(Role).filter(User.id == id, Role.name == "Citizen").first()
    if not citizen:
        raise HTTPException(status_code=404, detail="Citizen not found")
        
    new_status = status_update.get("status")
    if not new_status or new_status not in ["Active", "Suspended"]:
        raise HTTPException(status_code=400, detail="Invalid status value. Must be 'Active' or 'Suspended'.")
        
    citizen.status = new_status
    db.commit()
    return {"message": f"Citizen status updated to '{new_status}' successfully."}
