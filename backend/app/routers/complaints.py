import os
import re
import io
import uuid
import shutil
import json
from datetime import datetime
from typing import List, Optional, Tuple, Dict, Set
from PIL import Image
from fastapi import APIRouter, Depends, HTTPException, status, UploadFile, File, Form, Request
from fastapi.responses import FileResponse, StreamingResponse
from sqlalchemy.orm import Session, joinedload, selectinload
from sqlalchemy import func
from backend.app.core.database import get_db
from backend.app.core.config import settings
from backend.app.models.user import User, Officer
from backend.app.models.department import Department
from backend.app.models.complaint import (
    Complaint, ComplaintCategory, ComplaintImage,
    ComplaintStatusHistory, AIPrediction, DuplicateComplaintMapping,
    Notification, ComplaintEvidenceCheck
)
from backend.app.schemas.complaint import (
    ComplaintResponse, DuplicateWarningResponse, ComplaintStatusUpdate,
    CitizenVerifyResolutionRequest, EvidenceCheckResponse
)
from backend.app.routers.deps import get_current_active_user, get_current_citizen, get_current_officer
from backend.app.services import (
    translate_text, classify_complaint, classify_complaint_structured, predict_priority,
    verify_image, get_detected_objects, transcribe_audio,
    check_duplicate_complaint, assign_officer_to_complaint,
    compute_evidence_trust, compute_sla_deadline, compute_response_sla_deadline,
    compute_resolution_sla_deadline, get_sla_summary, verify_resolution_evidence,
    format_manual_review_remark, clean_gate_reasons
)
from backend.app.services.duplicate import haversine_distance

# ─────────────────────────────────────────────────────────────────────────────
# Cross-Department Evidence Conflict Detection
# ─────────────────────────────────────────────────────────────────────────────
DEPT_DEFECT_CLASSES: Dict[str, Set[str]] = {
    "BBMP": {"pothole", "road_crack", "damaged_road_sign"},
    "BSWML": {"garbage"},
    "BWSSB": {"water_leak"},
    "BESCOM": {"damaged_electrical_pole"},
}

NEUTRAL_CLASSES: Set[str] = {"streetlight", "fallen_tree", "graffiti"}

CATEGORY_CONSISTENT_OBJECTS: Dict[str, Set[str]] = {
    # BBMP Road & Footpath
    "Potholes & Damaged Roads": {"pothole", "road_crack", "damaged_road_sign"},
    "Pothole": {"pothole", "road_crack", "damaged_road_sign"},
    "Road Damage": {"pothole", "road_crack", "damaged_road_sign"},
    "Broken Footpaths & Walkways": {"road_crack", "pothole", "damaged_road_sign"},
    "Road & Footpath Encroachment": {"damaged_road_sign", "pothole", "road_crack"},
    "Construction Debris & Road Cave-in": {"road_crack", "pothole", "garbage"},

    # BBMP Drainage & Waterbodies
    "Blocked Stormwater Drains & Waterlogging": {"water_leak", "road_crack", "pothole", "garbage"},
    "Lakes & Water Bodies": {"water_leak", "garbage", "fallen_tree"},

    # BBMP Lighting & Trees & Parks
    "Damaged Streetlights": {"streetlight", "damaged_electrical_pole"},
    "Streetlight": {"streetlight", "damaged_electrical_pole"},
    "Tree Fall & Dangerous Branches": {"fallen_tree", "damaged_electrical_pole"},
    "Tree Fall": {"fallen_tree", "damaged_electrical_pole"},
    "Park Maintenance & Public Gardens": {"fallen_tree", "garbage", "damaged_road_sign", "graffiti"},

    # BBMP Sanitation / Animals / Amenities
    "Public Toilet & Civic Amenities": {"water_leak", "garbage", "graffiti"},
    "Stray Animal & Dead Animal Removal": {"garbage", "road_crack", "pothole"},
    "Others": {"pothole", "road_crack", "garbage", "water_leak", "damaged_electrical_pole", "streetlight", "fallen_tree", "damaged_road_sign", "graffiti"},

    # BESCOM Electricity & Power
    "Power Outage & Blackout": {"damaged_electrical_pole", "streetlight", "fallen_tree"},
    "Power Outage": {"damaged_electrical_pole", "streetlight", "fallen_tree"},
    "Frequent Power Cuts": {"damaged_electrical_pole", "streetlight"},
    "Voltage Fluctuation (Low/High)": {"damaged_electrical_pole"},
    "Transformer Failure & Sparks": {"damaged_electrical_pole"},
    "Damaged Electric Poles & Broken Wires": {"damaged_electrical_pole", "fallen_tree", "streetlight"},
    "Exposed Wires & Electrical Hazards": {"damaged_electrical_pole", "fallen_tree", "streetlight"},
    "Fallen Electric Wire": {"damaged_electrical_pole", "fallen_tree"},
    "Electricity Meter & Billing Issues": {"damaged_electrical_pole"},
    "Streetlight Power Supply Fault": {"streetlight", "damaged_electrical_pole"},

    # BWSSB Water & Sewerage
    "Water Pipeline Burst & Leakage": {"water_leak"},
    "Water Leakage": {"water_leak"},
    "No Water Supply": {"water_leak"},
    "Low Water Pressure": {"water_leak"},
    "Contaminated Drinking Water": {"water_leak"},
    "Sewage Overflow & Gutter Water": {"water_leak", "road_crack"},
    "Sewage Overflow": {"water_leak", "road_crack"},
    "Blocked Sewer Line & Manhole Overflow": {"water_leak", "road_crack"},
    "Damaged Manhole Cover & Missing Lid": {"water_leak", "pothole", "road_crack"},
    "Water Meter & Tanker Issues": {"water_leak"},

    # BSWML Solid Waste
    "Garbage Not Collected": {"garbage"},
    "Irregular Garbage Collection": {"garbage"},
    "Overflowing Garbage Bins & Blackspots": {"garbage"},
    "Illegal Roadside Waste Dumping": {"garbage"},
    "Foul Smell & Waste Health Hazard": {"garbage"},
    "Garbage Burning & Air Pollution": {"garbage"},
    "Wet & Dry Waste Segregation Issues": {"garbage"},
    "Bulk & Construction Waste Dumping": {"garbage", "road_crack"},
    "Dead Animal Waste on Road": {"garbage"},
    "Garbage": {"garbage"},
    "Illegal Dumping": {"garbage"},
}


def detect_department_conflict(
    text_category: str,
    text_dept: str,
    secondary_dept: Optional[str] = None,
    detected_set: Optional[Set[str]] = None,
    img_cat: str = "",
    semantic_status: str = "MATCH"
) -> Tuple[bool, Optional[str], Optional[str]]:
    """
    Evaluates whether evidence image conflicts with text-routed department.
    Principle: flag a complaint only if NO detected object supports the text category
    (or its secondary agency) AND at least one detected object, or a semantic MISMATCH,
    supports a different department.
    Text department is NEVER changed.
    """
    detected_set = detected_set or set()
    det_lower = {str(o).lower() for o in detected_set}
    img_cat_lower = (img_cat or "").lower()

    # Consistent objects for this category
    consistent_objs = set(CATEGORY_CONSISTENT_OBJECTS.get(text_category, set()))
    consistent_objs.update(NEUTRAL_CLASSES)

    # Secondary agency coordination allowances (e.g. tree on power lines, garbage in drain)
    if secondary_dept == "BSWML" and ("drain" in text_category.lower() or "water" in text_category.lower()):
        consistent_objs.add("garbage")
    elif secondary_dept == "BBMP" and ("wire" in text_category.lower() or "electric" in text_category.lower() or "power" in text_category.lower()):
        consistent_objs.add("fallen_tree")
    elif secondary_dept == "BBMP" and "garbage" in text_category.lower():
        consistent_objs.add("water_leak")

    # Check if ANY detected object supports the text category (or its secondary agency)
    has_supporting_object = bool(det_lower & consistent_objs)

    # Identify conflicting departments from detected defect classes
    conflicting_depts = set()
    for dept, defect_classes in DEPT_DEFECT_CLASSES.items():
        if dept != text_dept:
            unaccounted = (det_lower & defect_classes) - consistent_objs
            if unaccounted:
                conflicting_depts.add(dept)

    # Identify conflicting department from Gemini Vision semantic category
    semantic_conflict_dept = None
    if img_cat_lower:
        if any(k in img_cat_lower for k in ["pothole", "road damage", "damaged road", "broken footpath", "sidewalk", "pavement"]):
            if text_dept != "BBMP" and "pothole" not in consistent_objs and "road_crack" not in consistent_objs:
                semantic_conflict_dept = "BBMP"
        elif any(k in img_cat_lower for k in ["garbage", "solid waste", "waste dump", "trash", "food waste"]):
            if text_dept != "BSWML" and "garbage" not in consistent_objs:
                semantic_conflict_dept = "BSWML"
        elif any(k in img_cat_lower for k in ["water pipeline", "water pipe", "pipeline burst", "sewage overflow", "sewer line", "manhole"]):
            if text_dept != "BWSSB" and "water_leak" not in consistent_objs:
                semantic_conflict_dept = "BWSSB"
        elif any(k in img_cat_lower for k in ["power cut", "power outage", "transformer", "electric pole", "exposed wires"]):
            if text_dept != "BESCOM" and "damaged_electrical_pole" not in consistent_objs:
                semantic_conflict_dept = "BESCOM"

    # Flag ONLY if NO detected object supports the text category (or secondary agency)
    # AND (at least one detected object supports a different department OR semantic status is MISMATCH pointing to another dept)
    conflict = False
    img_dept = None
    reason = None

    if not has_supporting_object:
        if conflicting_depts:
            conflict = True
            for d in ["BBMP", "BSWML", "BWSSB", "BESCOM"]:
                if d in conflicting_depts:
                    img_dept = d
                    break
        elif semantic_status == "MISMATCH" and semantic_conflict_dept:
            conflict = True
            img_dept = semantic_conflict_dept

    if conflict and img_dept:
        reason = (
            f"Department mismatch between complaint text ({text_dept}) and "
            f"image evidence ({img_dept}: {img_cat or ', '.join(sorted(det_lower)) or 'conflicting evidence'}). "
            f"Retained text department {text_dept} pending manual officer review."
        )

    return conflict, img_dept, reason


router = APIRouter(prefix="/complaints", tags=["Complaints"])


# ─────────────────────────────────────────────────────────────────────────────
# GET /complaints/departments-categories — List the 4 departments & their categories
# ─────────────────────────────────────────────────────────────────────────────
@router.get("/departments-categories")
def get_departments_and_categories(db: Session = Depends(get_db)):
    """Returns the 4 Karnataka Civic Authorities (BBMP, BESCOM, BWSSB, BSWML) and their active categories."""
    dept_order = ["BBMP", "BESCOM", "BWSSB", "BSWML"]
    dept_domains = {
        "BBMP": "Roads & Civic Infrastructure (BBMP)",
        "BESCOM": "Electricity & Power Supply (BESCOM)",
        "BWSSB": "Water Supply & Sewerage Drainage (BWSSB)",
        "BSWML": "Solid Waste Management & Sanitation (BSWML)",
    }
    
    all_depts = db.query(Department).all()
    # Filter to only the 4 valid departments
    valid_depts = [d for d in all_depts if d.code in dept_domains]
    # Sort in canonical order
    valid_depts.sort(key=lambda d: dept_order.index(d.code) if d.code in dept_order else 99)
    
    result = []
    for d in valid_depts:
        categories = (
            db.query(ComplaintCategory)
            .filter(ComplaintCategory.department_id == d.id, ComplaintCategory.is_active == True)
            .order_by(ComplaintCategory.name)
            .all()
        )
        result.append({
            "id": d.id,
            "name": d.name,
            "code": d.code,
            "domain": dept_domains.get(d.code, "Civic Services"),
            "categories": [
                {
                    "id": cat.id,
                    "name": cat.name,
                    "default_priority": cat.default_priority,
                }
                for cat in categories
            ]
        })
    return result


# ─────────────────────────────────────────────────────────────────────────────
# POST /complaints/preview-ai — Real-time live AI translation & routing preview
# ─────────────────────────────────────────────────────────────────────────────
@router.post("/preview-ai")
def preview_complaint_ai(
    description: Optional[str] = Form(None),
    db: Session = Depends(get_db)
):
    """
    Live AI assistance: Detects language, translates to English, predicts category,
    priority, agency, subcategory, and evidence requirements across the 4 departments.
    """
    desc = (description or "").strip()
    if not desc or len(desc) < 3:
        return {
            "original_text": description or "",
            "translated_text": description or "",
            "detected_language": "en",
            "agency": "BBMP",
            "category": "Roads",
            "subcategory": "Pothole",
            "requires_image": True,
            "requires_gps": True,
            "predicted_department": "BBMP",
            "predicted_department_name": "Bruhat Bengaluru Mahanagara Palike",
            "predicted_category_name": "Potholes & Damaged Roads",
            "predicted_category_id": None,
            "predicted_priority": "Medium",
            "confidence": 0.50
        }

    translated_desc, detected_lang, _ = translate_text(description)
    structured_ai = classify_complaint_structured(translated_desc)
    pred_cat_name = structured_ai.get("category_name") or structured_ai.get("predicted_category_name", "Others")
    predicted_priority, prio_conf = predict_priority(translated_desc, pred_cat_name)

    cat = db.query(ComplaintCategory).filter(ComplaintCategory.name == pred_cat_name).first()
    if not cat:
        cat = db.query(ComplaintCategory).filter(ComplaintCategory.name == "Others").first()

    dept_code = structured_ai.get("agency", "BBMP")
    dept_name = cat.department.name if (cat and cat.department) else structured_ai.get("department_name", "Bruhat Bengaluru Mahanagara Palike")

    return {
        "original_text": description,
        "translated_text": translated_desc,
        "detected_language": detected_lang,
        "agency": dept_code,
        "category": structured_ai.get("category", "Roads"),
        "subcategory": structured_ai.get("subcategory", "Pothole"),
        "requires_image": structured_ai.get("requires_image", True),
        "requires_gps": structured_ai.get("requires_gps", True),
        "predicted_department": dept_code,
        "predicted_department_name": dept_name,
        "predicted_category_name": cat.name if cat else pred_cat_name,
        "predicted_category_id": cat.id if cat else None,
        "predicted_priority": predicted_priority,
        "confidence": structured_ai.get("confidence", 0.50)
    }


# ─────────────────────────────────────────────────────────────────────────────
# POST /complaints/verify-evidence — Pre-submission evidence consistency check
# ─────────────────────────────────────────────────────────────────────────────
@router.post("/verify-evidence")
def verify_complaint_evidence(
    description:   Optional[str]        = Form(None),
    category_id:   Optional[int]        = Form(None),
    category_name: Optional[str]        = Form(None),
    file:          UploadFile           = File(...),
    db:            Session              = Depends(get_db),
    current_user:  User                 = Depends(get_current_citizen)
):
    """
    Validates uploaded image against complaint description and category prior to full submission.
    Returns validation status, semantic match status, inferred image category, and mismatch reason.
    """
    file_ext = os.path.splitext(file.filename or "image.jpg")[1] or ".jpg"
    temp_filename = f"verify_{uuid.uuid4()}{file_ext}"
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    temp_path = os.path.join(settings.UPLOAD_DIR, temp_filename)

    try:
        with open(temp_path, "wb") as buf:
            shutil.copyfileobj(file.file, buf)

        desc = (description or "").strip()
        translated_desc, _, _ = translate_text(desc) if desc else ("", "en", 0.0)

        effective_cat = category_name or "General Civic"
        if category_id:
            c = db.query(ComplaintCategory).filter(ComplaintCategory.id == category_id).first()
            if c:
                effective_cat = c.name
        elif desc:
            pred_cat, _ = classify_complaint(translated_desc)
            if pred_cat:
                effective_cat = pred_cat

        from datetime import datetime
        evidence_res = compute_evidence_trust(
            live_lat=12.9716,
            live_lon=77.5946,
            image_path=temp_path,
            category_name=effective_cat,
            submission_timestamp=datetime.utcnow(),
            db=db,
            complaint_description=translated_desc,
            original_filename=file.filename if file else None,
        )

        sem_status = evidence_res.get("semantic_match_status", "MATCH")
        is_indoor = (
            evidence_res.get("image_category") == "Indoor Device / Screen" or
            evidence_res.get("quality_check") == "INDOOR_DEVICE"
        )
        is_valid = (sem_status in ["MATCH", "PARTIAL_MATCH"]) and not is_indoor

        reasons = clean_gate_reasons(evidence_res.get("gate_reasons"))
        specific_reason = None
        for r in reasons:
            if "Semantic Mismatch" not in r:
                specific_reason = r
                break

        img_category = evidence_res.get("image_category")
        mismatch_message = None
        if sem_status == "UNCERTAIN":
            mismatch_message = (
                "The uploaded image is blurry, distant, or ambiguous. "
                "Please upload a clearer close-up photograph of the issue, or continue to submit for manual officer review."
            )
        elif sem_status == "MISMATCH":
            if specific_reason:
                mismatch_message = f"{specific_reason}. Please upload a photo that matches your complaint."
            elif img_category:
                mismatch_message = (
                    f"Uploaded image depicts '{img_category}', which does not match your complaint description "
                    f"('{effective_cat}'). Please upload an image showing the reported civic issue."
                )
            else:
                mismatch_message = (
                    f"Uploaded image does not visibly support the reported issue ('{effective_cat}'). "
                    f"Please upload a photo showing the civic problem."
                )
        else:
            mismatch_message = f"Evidence photo visibly supports reported issue ('{img_category or effective_cat}')."

        return {
            "is_valid": is_valid,
            "verdict": sem_status,  # MATCH | MISMATCH | UNCERTAIN
            "semantic_match_status": sem_status,
            "semantic_confidence": evidence_res.get("semantic_confidence", 0.0),
            "detected_issue": img_category or effective_cat,
            "image_category": img_category,
            "image_verification_result": evidence_res.get("image_verification_result"),
            "mismatch_message": mismatch_message,
            "details": evidence_res.get("verification_details"),
            "gate_reasons": reasons,
            "provider": getattr(settings, "VISION_PROVIDER", "both"),
        }
    finally:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except Exception:
                pass


# ─────────────────────────────────────────────────────────────────────────────
# GET /complaints/media-stream/{filename:path} — Robust audio/image stream with range headers
# ─────────────────────────────────────────────────────────────────────────────
@router.get("/media-stream/{filename:path}")
def stream_media(filename: str, request: Request):
    """
    Direct media streaming endpoint supporting byte-range requests and explicit audio/image MIME types.
    Ensures audio playback (.webm, .wav) and image loading work across all browsers with full Range (206) seeking support.
    """
    clean_name = filename.replace("\\", "/").strip("/")
    if clean_name.startswith("static/uploads/"):
        clean_name = clean_name[len("static/uploads/"):]
    elif clean_name.startswith("uploads/"):
        clean_name = clean_name[len("uploads/"):]

    file_path = os.path.join(settings.UPLOAD_DIR, clean_name)
    if not os.path.exists(file_path):
        alt_path = os.path.join(settings.ROOT_PROJECT_DIR, "static", clean_name)
        if os.path.exists(alt_path):
            file_path = alt_path
        else:
            raise HTTPException(status_code=404, detail="Media file not found")

    ext = os.path.splitext(file_path)[1].lower()
    media_types = {
        ".webm": "audio/webm",
        ".wav": "audio/wav",
        ".ogg": "audio/ogg",
        ".mp3": "audio/mpeg",
        ".m4a": "audio/mp4",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".png": "image/png",
        ".webp": "image/webp",
    }
    content_type = media_types.get(ext, "application/octet-stream")
    file_size = os.path.getsize(file_path)

    # Handle HTTP Byte-Range requests for seamless audio seeking and playback in HTML5 <audio>
    range_header = request.headers.get("range")
    if range_header:
        range_match = re.match(r"bytes=(\d+)-(\d*)", range_header.strip())
        if range_match:
            start = int(range_match.group(1))
            end = int(range_match.group(2)) if range_match.group(2) else file_size - 1
            start = max(0, min(start, file_size - 1))
            end = min(end, file_size - 1)
            chunk_length = end - start + 1

            def iter_chunk():
                with open(file_path, "rb") as f:
                    f.seek(start)
                    remaining = chunk_length
                    while remaining > 0:
                        chunk = f.read(min(remaining, 65536))
                        if not chunk:
                            break
                        remaining -= len(chunk)
                        yield chunk

            resp_headers = {
                "Content-Range": f"bytes {start}-{end}/{file_size}",
                "Accept-Ranges": "bytes",
                "Content-Length": str(chunk_length),
                "Access-Control-Allow-Origin": "*",
                "Access-Control-Expose-Headers": "Content-Range, Accept-Ranges, Content-Length",
            }
            return StreamingResponse(iter_chunk(), status_code=206, headers=resp_headers, media_type=content_type)

    # Standard full response with Accept-Ranges declared
    headers = {
        "Accept-Ranges": "bytes",
        "Content-Length": str(file_size),
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Expose-Headers": "Content-Range, Accept-Ranges, Content-Length",
    }
    return FileResponse(file_path, media_type=content_type, headers=headers)



import re

def is_untranslated_script(text: Optional[str]) -> bool:
    if not text or not text.strip():
        return True
    if re.search(r'[\u0C80-\u0CFF\u0900-\u097F]', text):
        return True
    return False


# ─────────────────────────────────────────────────────────────────────────────
# Helper: Serialise a Complaint ORM object to API response dict
# ─────────────────────────────────────────────────────────────────────────────
def serialize_complaint(c: Complaint, db: Session, user_role: Optional[str] = None) -> dict:
    citizen_name    = c.citizen.name if c.citizen else "Citizen"
    category_name   = c.category.name if c.category else "Others"
    department_name = c.category.department.name if (c.category and c.category.department) else "BBMP"
    department_id   = c.category.department.id if (c.category and c.category.department) else 1

    assigned_officer_name = None
    if c.assigned_officer:
        if hasattr(c.assigned_officer, "user") and c.assigned_officer.user:
            assigned_officer_name = c.assigned_officer.user.name
        else:
            officer_user = db.query(User).filter(User.id == c.assigned_officer.user_id).first()
            if officer_user:
                assigned_officer_name = officer_user.name

    # Resolve linked child duplicates (for parent tickets) or parent ticket (for child reports)
    linked_duplicates = []
    parent = None
    if c.duplicate_of_complaint_id:
        parent = db.query(Complaint).filter(Complaint.id == c.duplicate_of_complaint_id).first()
    else:
        linked_duplicates = db.query(Complaint).filter(Complaint.duplicate_of_complaint_id == c.id).all()

    raw_images = list(c.images or [])
    seen_img_urls = {img.image_url for img in raw_images}
    if linked_duplicates:
        for dup in linked_duplicates:
            for d_img in (dup.images or []):
                if d_img.image_url not in seen_img_urls:
                    seen_img_urls.add(d_img.image_url)
                    raw_images.append(d_img)
    if parent:
        for p_img in (parent.images or []):
            if p_img.image_url not in seen_img_urls:
                seen_img_urls.add(p_img.image_url)
                raw_images.append(p_img)

    images_res = [
        {
            "id": img.id,
            "image_url": img.image_url,
            "image_type": img.image_type,
            "is_verified": img.is_verified,
            "confidence_score": img.confidence_score,
            "bounding_boxes": getattr(img, "bounding_boxes", None),
            "quality_status": getattr(img, "quality_status", None),
            "perceptual_hash": getattr(img, "perceptual_hash", None),
            "created_at": img.created_at,
        }
        for img in raw_images
    ]

    history_res = [
        {
            "id": h.id,
            "status": h.status,
            "remarks": h.remarks,
            "changed_by_name": h.changed_by_user.name if h.changed_by_user else "System",
            "created_at": h.created_at,
        }
        for h in (c.status_history or [])
    ]

    ai_pred_res = None
    if c.ai_prediction:
        pred_cat_name = c.ai_prediction.predicted_category.name if (c.ai_prediction.predicted_category) else "Others"
        ai_pred_res = {
            "id":                       c.ai_prediction.id,
            "predicted_category_name":  pred_cat_name,
            "category_confidence":      c.ai_prediction.category_confidence,
            "predicted_priority":       c.ai_prediction.predicted_priority,
            "priority_confidence":      c.ai_prediction.priority_confidence,
            "translation_time":         c.ai_prediction.translation_time,
            "transcription_used":       c.ai_prediction.transcription_used,
            "created_at":               c.ai_prediction.created_at,
        }

    evidence_res = None
    image_verification_result = "Image matches complaint"
    if c.evidence_check:
        ev = c.evidence_check
        sem_st = getattr(ev, "semantic_match_status", "MATCH")
        if sem_st == "MISMATCH" or getattr(ev, "verification_decision", "VERIFIED") == "REJECTED":
            image_verification_result = "Image does not match complaint"
        elif sem_st == "UNCERTAIN":
            image_verification_result = "Image is ambiguous or unclear"
        else:
            image_verification_result = "Image matches complaint"
        evidence_res = {
            "verification_decision":    getattr(ev, "verification_decision", "VERIFIED") or "VERIFIED",
            "image_verification_result": image_verification_result,
            "trust_score":              ev.trust_score,
            "trust_level":              ev.trust_level,
            "live_gps_provided":        ev.live_gps_provided,
            "exif_gps_found":           ev.exif_gps_found,
            "gps_distance_m":           ev.gps_distance_m,
            "gps_match":                ev.gps_match,
            "gps_accuracy":             getattr(ev, "gps_accuracy", None),
            "geo_status":               getattr(ev, "geo_status", "MATCH") or "MATCH",
            "timestamp_valid":          ev.timestamp_valid,
            "freshness_status":         getattr(ev, "freshness_status", "FRESH") or "FRESH",
            "vision_objects_detected":  ev.vision_objects_detected,
            "vision_agreement_score":   ev.vision_agreement_score,
            "semantic_match_status":    getattr(ev, "semantic_match_status", "MATCH") or "MATCH",
            "semantic_confidence":      getattr(ev, "semantic_confidence", 0.0) or 0.0,
            "image_category":           getattr(ev, "image_category", None),
            "is_reused_image":          getattr(ev, "is_reused_image", False) or False,
            "reused_complaint_id":      getattr(ev, "reused_complaint_id", None),
            "quality_check":            getattr(ev, "quality_check", None),
            "gate_reasons":             getattr(ev, "gate_reasons", None),
            "verification_details":     ev.verification_details,
        }

    sla_res = get_sla_summary(c)

    # Phase 10 Duplicate & Impact calculations
    is_duplicate = False
    parent_complaint_id = None
    child_report_id = None
    parent_status = None
    impact_count = getattr(c, "impact_count", 1) or 1
    dup_message = None
    parent_history_res = []
    child_count = 0

    if c.duplicate_of_complaint_id:
        is_duplicate = True
        parent_complaint_id = c.duplicate_of_complaint_id
        child_report_id = c.id
        if parent:
            parent_status = parent.status
            impact_count = parent.impact_count or 1
            dup_message = f"This issue has already been reported by another citizen. Your report has been linked to Complaint #{parent.id}."
            parent_history_res = [
                {
                    "id": h.id,
                    "status": h.status,
                    "remarks": h.remarks,
                    "changed_by_name": h.changed_by_user.name if h.changed_by_user else "System",
                    "created_at": h.created_at,
                }
                for h in (parent.status_history or [])
            ]
        else:
            parent_status = c.status
    else:
        child_count = len(linked_duplicates)
        impact_count = max(getattr(c, "impact_count", 1) or 1, child_count + 1)

    desc = c.description
    orig_desc = c.original_description

    if user_role == "Officer":
        # Keep English translated text as primary officer display (desc)
        # Preserve original_description so the officer can view original citizen text on demand
        if not desc or is_untranslated_script(desc):
            desc = "Translation unavailable"

    audio_url = c.audio_url
    if not audio_url and linked_duplicates:
        for dup in linked_duplicates:
            if dup.audio_url:
                audio_url = dup.audio_url
                break
    elif not audio_url and parent and parent.audio_url:
        audio_url = parent.audio_url

    return {
        "id":                       c.id,
        "citizen_id":               c.citizen_id,
        "citizen_name":             citizen_name,
        "category_id":              c.category_id,
        "category_name":            category_name,
        "department_id":            department_id,
        "department_name":          department_name,
        "description":              desc,
        "original_description":     orig_desc,
        "language":                 c.language,
        "detected_language":        c.detected_language,
        "audio_url":                audio_url,
        "location_latitude":        c.location_latitude,
        "location_longitude":       c.location_longitude,
        "location_address":         c.location_address,
        "status":                   c.status,
        "priority":                 c.priority,
        "assigned_officer_id":      c.assigned_officer_id,
        "assigned_officer_name":    assigned_officer_name,
        "duplicate_of_complaint_id": c.duplicate_of_complaint_id,
        "sla_deadline":             c.sla_deadline.isoformat() if c.sla_deadline else None,
        "sla_status":               c.sla_status or "Normal",
        "response_sla_deadline":    c.response_sla_deadline.isoformat() if getattr(c, "response_sla_deadline", None) else None,
        "response_sla_status":      getattr(c, "response_sla_status", "Pending") or "Pending",
        "is_escalated":             c.is_escalated or False,
        "citizen_verified":         c.citizen_verified,
        "citizen_feedback_rating":  c.citizen_feedback_rating,
        "citizen_feedback_remarks": c.citizen_feedback_remarks,
        "reopen_count":             c.reopen_count or 0,
        "created_at":               c.created_at,
        "updated_at":               c.updated_at,
        "images":                   images_res,
        "status_history":           history_res,
        "ai_prediction":            ai_pred_res,
        "evidence_check":           evidence_res,
        "image_verification_result": image_verification_result,
        "sla_summary":              sla_res,
        "is_duplicate":             is_duplicate,
        "parent_complaint_id":      parent_complaint_id,
        "child_report_id":          child_report_id,
        "parent_status":            parent_status,
        "impact_count":             impact_count,
        "message":                  dup_message,
        "parent_status_history":    parent_history_res,
        "linked_reports_count":     child_count if not is_duplicate else 0,
    }


# ─────────────────────────────────────────────────────────────────────────────
# POST /complaints/check-duplicate
# ─────────────────────────────────────────────────────────────────────────────
@router.post("/check-duplicate", response_model=DuplicateWarningResponse)
def check_duplicate(
    latitude:      float = Form(...),
    longitude:     float = Form(...),
    description:   str   = Form(...),
    category_name: str   = Form(...),
    db: Session = Depends(get_db)
):
    category = db.query(ComplaintCategory).filter(ComplaintCategory.name == category_name).first()
    if not category:
        return {"is_duplicate": False, "duplicate_of_id": None, "similarity_score": 0.0,
                "message": "Category not found."}

    is_dup, dup_id, score = check_duplicate_complaint(
        db, latitude, longitude, description, category.id,
        distance_threshold_m=100.0, similarity_threshold=0.85
    )

    if is_dup and dup_id:
        parent = db.query(Complaint).filter(Complaint.id == dup_id).first()
        parent_status = parent.status if parent else "In Progress"
        parent_category = parent.category.name if parent and parent.category else category_name
        parent_location = (parent.location_address or f"({parent.location_latitude:.4f}, {parent.location_longitude:.4f})") if parent else "Nearby"
        impact_count = (parent.impact_count or 1) if parent else 1

        return {
            "is_duplicate": True,
            "duplicate_of_id": dup_id,
            "parent_complaint_id": dup_id,
            "similarity_score": round(score, 4),
            "parent_status": parent_status,
            "parent_category": parent_category,
            "parent_location": parent_location,
            "impact_count": impact_count,
            "message": f"This issue has already been reported nearby. Linked to Complaint #{dup_id}.",
        }
    return {
        "is_duplicate": False,
        "duplicate_of_id": None,
        "parent_complaint_id": None,
        "similarity_score": round(score, 4),
        "parent_status": None,
        "parent_category": None,
        "parent_location": None,
        "impact_count": 1,
        "message": "No duplicate issues detected nearby.",
    }


# ─────────────────────────────────────────────────────────────────────────────
# POST /complaints  — raise a new complaint (text, voice, or image)
# ─────────────────────────────────────────────────────────────────────────────
@router.post("", response_model=ComplaintResponse, status_code=status.HTTP_201_CREATED)
def raise_complaint(
    description:        Optional[str]  = Form(None),
    language:           str            = Form("English"),
    location_latitude:  float          = Form(...),
    location_longitude: float          = Form(...),
    location_address:   Optional[str]  = Form(None),
    category_id:        Optional[int]  = Form(None),
    department_id:      Optional[int]  = Form(None),
    duplicate_of_id:    Optional[int]  = Form(None),
    gps_accuracy:       Optional[float] = Form(None),
    file:               Optional[UploadFile] = File(None),
    audio_file:         Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_citizen)
):
    # Phase 5: Mandatory Image Evidence Check
    if not file or not file.filename:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Evidence image is mandatory. Please capture or upload a photo of the civic issue."
        )

    original_description = description
    audio_url: Optional[str] = None
    transcription_used = False

    # ── 0. Voice / Audio Transcription ────────────────────────────────────────
    if audio_file and audio_file.filename:
        audio_ext = os.path.splitext(audio_file.filename or "audio.wav")[1] or ".wav"
        audio_filename = f"audio_{uuid.uuid4()}{audio_ext}"
        os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
        audio_path = os.path.join(settings.UPLOAD_DIR, audio_filename)
        with open(audio_path, "wb") as buf:
            shutil.copyfileobj(audio_file.file, buf)
        audio_url = f"/static/uploads/{audio_filename}"

        transcribed, src = transcribe_audio(audio_path)
        if transcribed and src == "speech_recognition":
            if description and description.strip():
                description = f"{description.strip()} | [Voice Note: {transcribed}]"
            else:
                description = transcribed
            transcription_used = True
        elif transcribed:
            if description and description.strip():
                description = f"{description.strip()} | [Voice Note: {transcribed}]"
            else:
                description = transcribed
                transcription_used = True

    # Fallback if text description is omitted (text is optional)
    if not description or not description.strip():
        loc_hint = f" at {location_address}" if location_address and location_address.strip() else ""
        if audio_url:
            description = f"Civic issue reported via voice recording and photo evidence{loc_hint}."
        else:
            description = f"Civic issue reported via photo evidence{loc_hint}."
        if not original_description:
            original_description = description

    # ── 1. Translation and Language Detection ─────────────────────────────────
    translated_desc, detected_lang, trans_time = translate_text(description)

    # ── 2. Category Selection / AI Classification ─────────────────────────────
    # Check if citizen explicitly specified a category
    category = None
    if category_id:
        category = db.query(ComplaintCategory).filter(ComplaintCategory.id == category_id).first()

    predicted_cat_name, cat_conf = classify_complaint(translated_desc)
    
    if not category:
        category = db.query(ComplaintCategory).filter(ComplaintCategory.name == predicted_cat_name).first()
        if not category:
            category = db.query(ComplaintCategory).filter(ComplaintCategory.name == "Others").first()
            predicted_cat_name = "Others"
            cat_conf = 0.50
    else:
        # If user explicitly chose, keep category confidence high
        cat_conf = 1.0

    # ── 3. AI Priority Prediction (Explainable Hybrid 5-Factor Score) ──────────
    predicted_priority, prio_conf = predict_priority(
        description=translated_desc,
        category_name=category.name,
        impact_count=1,
        location_address=location_address,
        ai_confidence=cat_conf
    )

    # ── 3.5 Handle Image Upload & Multimodal Evidence Verification ────────────
    image_path = None
    web_url = None
    if file:
        file_ext = os.path.splitext(file.filename or "image.jpg")[1] or ".jpg"
        unique_filename = f"{uuid.uuid4()}{file_ext}"
        os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
        file_path = os.path.join(settings.UPLOAD_DIR, unique_filename)

        with open(file_path, "wb") as buf:
            shutil.copyfileobj(file.file, buf)

        web_url = f"/static/uploads/{unique_filename}"
        image_path = file_path

    effective_cat_name = category.name if category else predicted_cat_name
    from datetime import datetime
    evidence_data = compute_evidence_trust(
        live_lat=location_latitude,
        live_lon=location_longitude,
        image_path=image_path,
        category_name=effective_cat_name,
        submission_timestamp=datetime.utcnow(),
        gps_accuracy=gps_accuracy,
        db=db,
        complaint_description=translated_desc,
        original_filename=file.filename if file else None,
    )

    # ── 3.6 Enforce Image-Text Matching Gate (Reject Mismatched Evidence) ───────
    if image_path:
        sem_status = evidence_data.get("semantic_match_status")
        is_indoor = (
            evidence_data.get("image_category") == "Indoor Device / Screen" or
            evidence_data.get("quality_check") == "INDOOR_DEVICE"
        )
        if sem_status == "MISMATCH" or is_indoor:
            # Clean up the temporarily uploaded evidence file
            if file_path and os.path.exists(file_path):
                try:
                    os.remove(file_path)
                except Exception:
                    pass

            # Extract specific semantic rejection reason
            reasons = clean_gate_reasons(evidence_data.get("gate_reasons"))
            specific_reason = None
            for r in reasons:
                if "Semantic Mismatch" not in r:
                    specific_reason = r
                    break
            img_category = evidence_data.get("image_category")

            if specific_reason:
                err_detail = f"Evidence verification failed: {specific_reason}. Please upload a photo that matches your complaint."
            elif img_category:
                err_detail = (
                    f"Evidence verification failed: Uploaded image does not match the complaint description. "
                    f"The image depicts '{img_category}', but the complaint describes '{effective_cat_name}'. "
                    f"Please upload a photo depicting the reported civic issue."
                )
            else:
                err_detail = (
                    f"Evidence verification failed: Uploaded image does not match the complaint description "
                    f"('{effective_cat_name}'). Please upload valid civic hazard evidence."
                )

            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=err_detail
            )

    # ── 4. Duplicate Detection (Enhanced with Multimodal Verification) ─────────
    # Check for cross-department conflict between text routing and image evidence
    dept_mismatch_reason = None
    if image_path:
        vis_objs = evidence_data.get("vision_objects_detected")
        detected_objs_list = []
        if isinstance(vis_objs, str):
            try:
                detected_objs_list = json.loads(vis_objs)
            except Exception:
                detected_objs_list = []
        elif isinstance(vis_objs, list):
            detected_objs_list = vis_objs

        det_set = set(str(o).lower() for o in detected_objs_list)
        text_dept_code = category.department.code if (category and category.department) else "BBMP"
        text_category_name = category.name if category else predicted_cat_name

        # Resolve secondary department if any
        sec_dept = None
        try:
            sec_routing = classify_complaint_structured(translated_desc)
            sec_dept = sec_routing.get("secondary_agency")
        except Exception:
            sec_dept = None

        has_conflict, conflict_dept, conflict_reason = detect_department_conflict(
            text_category=text_category_name,
            text_dept=text_dept_code,
            secondary_dept=sec_dept,
            detected_set=det_set,
            img_cat=evidence_data.get("image_category") or "",
            semantic_status=evidence_data.get("semantic_match_status") or "MATCH",
        )

        if has_conflict:
            evidence_data["verification_decision"] = "MANUAL_REVIEW"
            dept_mismatch_reason = conflict_reason

    assigned_duplicate_id = duplicate_of_id
    duplicate_score = 0.0
    dup_review_flag = None
    dup_details = {}
    if not assigned_duplicate_id:
        is_dup, dup_id, score, dup_review_flag, dup_details = check_duplicate_complaint(
            db, location_latitude, location_longitude, translated_desc, category.id,
            distance_threshold_m=100.0, similarity_threshold=0.85,
            image_path=image_path,
            image_semantic_status=evidence_data.get("semantic_match_status"),
            perceptual_hash=evidence_data.get("perceptual_hash"),
            return_details=True
        )
        if is_dup:
            assigned_duplicate_id = dup_id
            duplicate_score = score
        elif dup_review_flag in ["MANUAL_REVIEW_CONFLICT", "INCONCLUSIVE_REVIEW"]:
            # Requirements 3 & 5: Flag for manual review instead of auto-merging or marking suspicious
            evidence_data["verification_decision"] = "MANUAL_REVIEW"
    else:
        duplicate_score = 1.0

    # Ensure assigned_duplicate_id links to root operational complaint
    parent_complaint = None
    if assigned_duplicate_id:
        parent_candidate = db.query(Complaint).filter(Complaint.id == assigned_duplicate_id).first()
        if parent_candidate:
            if parent_candidate.duplicate_of_complaint_id:
                root_parent = db.query(Complaint).filter(Complaint.id == parent_candidate.duplicate_of_complaint_id).first()
                if root_parent:
                    assigned_duplicate_id = root_parent.id
                    parent_complaint = root_parent
                else:
                    parent_complaint = parent_candidate
            else:
                parent_complaint = parent_candidate
        else:
            assigned_duplicate_id = None

    # Idempotency check: did this citizen already submit a duplicate report for this parent complaint?
    if assigned_duplicate_id and parent_complaint:
        from datetime import datetime as dt
        existing_report = db.query(Complaint).filter(
            Complaint.citizen_id == current_user.id,
            Complaint.duplicate_of_complaint_id == assigned_duplicate_id,
        ).order_by(Complaint.created_at.desc()).first()

        if existing_report:
            time_diff = (dt.utcnow() - existing_report.created_at).total_seconds()
            if existing_report.description == translated_desc or existing_report.original_description == original_description or time_diff < 600:
                # Idempotent response: return existing child complaint without duplicate creation or impact inflation
                return serialize_complaint(existing_report, db)

    # ── 5. Compute SLA Deadlines (Response & Resolution SLAs) ─────────────────
    from datetime import datetime
    sla_deadline = compute_resolution_sla_deadline(db, category.id, predicted_priority)
    response_sla_deadline = compute_response_sla_deadline(db, category.id, predicted_priority)

    # Status for child report should reflect parent's status (never silently Closed!)
    initial_status = parent_complaint.status if (assigned_duplicate_id and parent_complaint) else "Registered"

    # ── 6. Create Complaint DB record ─────────────────────────────────────────
    complaint = Complaint(
        citizen_id=current_user.id,
        category_id=category.id,
        description=translated_desc,
        original_description=original_description,
        language=language,
        detected_language=detected_lang,
        audio_url=audio_url,
        location_latitude=location_latitude,
        location_longitude=location_longitude,
        location_address=location_address,
        status=initial_status,
        priority=predicted_priority,
        duplicate_of_complaint_id=assigned_duplicate_id,
        impact_count=1,
        sla_deadline=sla_deadline,
        response_sla_deadline=response_sla_deadline,
        sla_status="Normal",
        response_sla_status="Pending",
        is_escalated=False,
        reopen_count=0,
    )
    db.add(complaint)
    db.flush()

    # Status history entry
    if assigned_duplicate_id:
        db.add(ComplaintStatusHistory(
            complaint_id=complaint.id,
            status=initial_status,
            remarks=f"Report linked to existing Complaint #{assigned_duplicate_id}.",
            changed_by_user_id=current_user.id
        ))
    else:
        init_remarks = "Complaint registered in system."
        if dept_mismatch_reason:
            init_remarks = f"Complaint registered and flagged for manual review: {dept_mismatch_reason}"
        elif dup_review_flag == "MANUAL_REVIEW_CONFLICT":
            init_remarks = f"Complaint registered and flagged for manual review: {dup_details.get('reason', 'Image matches existing complaint but location/description differs.')}"
        elif dup_review_flag == "INCONCLUSIVE_REVIEW":
            init_remarks = f"Complaint registered and flagged for manual review: {dup_details.get('reason', 'Borderline similarity with nearby complaint.')}"
        elif evidence_data.get("verification_decision") == "MANUAL_REVIEW":
            init_remarks = format_manual_review_remark(evidence_data.get("gate_reasons"))

        db.add(ComplaintStatusHistory(
            complaint_id=complaint.id,
            status="Registered",
            remarks=init_remarks,
            changed_by_user_id=current_user.id
        ))

    # AI Predictions record
    db.add(AIPrediction(
        complaint_id=complaint.id,
        predicted_category_id=category.id,
        category_confidence=cat_conf,
        predicted_priority=predicted_priority,
        priority_confidence=prio_conf,
        translation_time=trans_time,
        transcription_used=transcription_used,
    ))

    # ── 7. Handle Duplicate / Original paths ──────────────────────────────────
    if assigned_duplicate_id and parent_complaint:
        db.add(DuplicateComplaintMapping(
            original_complaint_id=assigned_duplicate_id,
            duplicate_complaint_id=complaint.id,
            similarity_score=duplicate_score or 0.90,
        ))
        
        # Increment parent's impact / citizen-report count
        parent_complaint.impact_count = (parent_complaint.impact_count or 1) + 1
        
        # Phase 10 / Priority: Elevate parent priority with more linked reports (explainable hybrid score)
        new_parent_prio, new_prio_conf = predict_priority(
            description=parent_complaint.description,
            category_name=parent_complaint.category.name if parent_complaint.category else category.name,
            impact_count=parent_complaint.impact_count,
            location_address=parent_complaint.location_address,
            ai_confidence=cat_conf
        )
        prio_rank = {"Low": 1, "Medium": 2, "High": 3, "Critical": 4}
        if prio_rank.get(new_parent_prio, 2) > prio_rank.get(parent_complaint.priority, 2):
            old_prio = parent_complaint.priority
            parent_complaint.priority = new_parent_prio
            parent_complaint.sla_deadline = compute_resolution_sla_deadline(db, parent_complaint.category_id, new_parent_prio)
            parent_complaint.response_sla_deadline = compute_response_sla_deadline(db, parent_complaint.category_id, new_parent_prio)
            db.add(ComplaintStatusHistory(
                complaint_id=parent_complaint.id,
                status=parent_complaint.status,
                remarks=f"Priority elevated from {old_prio} to {new_parent_prio} based on {parent_complaint.impact_count} linked citizen reports.",
                changed_by_user_id=current_user.id
            ))

        db.flush()

        db.add(Notification(
            user_id=current_user.id,
            complaint_id=complaint.id,
            message=f"Your report #{complaint.id} has been linked to Complaint #{assigned_duplicate_id}. Current status: {initial_status}.",
            notification_type="General",
        ))
    else:
        # Route to department officer only for unique/parent complaint
        assign_officer_to_complaint(db, complaint)

    # ── 8. Persist Uploaded Evidence & Verification Records ───────────────────

    if image_path:
        is_verified = (evidence_data["verification_decision"] in ["VERIFIED", "PARTIALLY_VERIFIED"])
        img_conf = evidence_data["semantic_confidence"]

        db_image = ComplaintImage(
            complaint_id=complaint.id,
            image_url=web_url,
            image_type="Reporting",
            is_verified=is_verified,
            confidence_score=img_conf,
            bounding_boxes=evidence_data.get("bounding_boxes"),
            quality_status=evidence_data.get("quality_check"),
            perceptual_hash=evidence_data.get("perceptual_hash"),
        )
        db.add(db_image)
        db.flush()

    ev_check = ComplaintEvidenceCheck(
        complaint_id=complaint.id,
        live_gps_provided=evidence_data["live_gps_provided"],
        exif_gps_found=evidence_data["exif_gps_found"],
        gps_distance_m=evidence_data["gps_distance_m"],
        gps_match=evidence_data["gps_match"],
        vision_objects_detected=evidence_data["vision_objects_detected"],
        vision_agreement_score=evidence_data["vision_agreement_score"],
        timestamp_valid=evidence_data["timestamp_valid"],
        trust_score=evidence_data["trust_score"],
        trust_level=evidence_data["trust_level"],
        verification_details=evidence_data["verification_details"],
        # Phase 8/9 hardening fields:
        verification_decision=evidence_data["verification_decision"],
        geo_status=evidence_data["geo_status"],
        gps_accuracy=evidence_data["gps_accuracy"],
        freshness_status=evidence_data["freshness_status"],
        semantic_match_status=evidence_data["semantic_match_status"],
        semantic_confidence=evidence_data["semantic_confidence"],
        image_category=evidence_data["image_category"],
        is_reused_image=evidence_data["is_reused_image"],
        reused_complaint_id=evidence_data["reused_complaint_id"],
        perceptual_hash=evidence_data["perceptual_hash"],
        quality_check=evidence_data["quality_check"],
        gate_reasons=evidence_data["gate_reasons"],
    )
    db.add(ev_check)

    db.commit()
    db.refresh(complaint)
    user_role = current_user.role.name if current_user and hasattr(current_user, "role") and current_user.role else None
    return serialize_complaint(complaint, db, user_role=user_role)


# ─────────────────────────────────────────────────────────────────────────────
# GET /complaints  — list (role-filtered)
# ─────────────────────────────────────────────────────────────────────────────
@router.get("", response_model=List[ComplaintResponse])
def get_complaints(
    status_filter: Optional[str] = None,
    category_id:   Optional[int] = None,
    priority:      Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    query = db.query(Complaint).options(
        joinedload(Complaint.citizen),
        joinedload(Complaint.category).joinedload(ComplaintCategory.department),
        joinedload(Complaint.assigned_officer).joinedload(Officer.user),
        selectinload(Complaint.images),
        selectinload(Complaint.status_history).joinedload(ComplaintStatusHistory.changed_by_user),
        joinedload(Complaint.ai_prediction).joinedload(AIPrediction.predicted_category),
        joinedload(Complaint.evidence_check),
    )

    if current_user.role.name == "Citizen":
        query = query.filter(Complaint.citizen_id == current_user.id)
    elif current_user.role.name == "Officer":
        officer = db.query(Officer).filter(Officer.user_id == current_user.id).first()
        if not officer:
            raise HTTPException(status_code=400, detail="Officer profile not found")
        query = query.filter(Complaint.assigned_officer_id == officer.id)
    # Admin sees everything

    if status_filter:
        query = query.filter(Complaint.status == status_filter)
    if category_id:
        query = query.filter(Complaint.category_id == category_id)
    if priority:
        query = query.filter(Complaint.priority == priority)

    complaints = query.order_by(Complaint.created_at.desc()).all()
    user_role = current_user.role.name if current_user and hasattr(current_user, "role") and current_user.role else None
    return [serialize_complaint(c, db, user_role=user_role) for c in complaints]


# ─────────────────────────────────────────────────────────────────────────────
# GET /complaints/nearby
# ─────────────────────────────────────────────────────────────────────────────
@router.get("/nearby", response_model=List[ComplaintResponse])
def get_nearby_complaints(
    latitude:      float,
    longitude:     float,
    radius_meters: float = 1000.0,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    delta = 0.01
    candidates = db.query(Complaint).filter(
        Complaint.location_latitude.between(latitude - delta, latitude + delta),
        Complaint.location_longitude.between(longitude - delta, longitude + delta)
    ).all()

    user_role = current_user.role.name if current_user and hasattr(current_user, "role") and current_user.role else None
    nearby = []
    for c in candidates:
        dist = haversine_distance(latitude, longitude, c.location_latitude, c.location_longitude)
        if dist <= radius_meters:
            nearby.append(serialize_complaint(c, db, user_role=user_role))
    return nearby


# ─────────────────────────────────────────────────────────────────────────────
# GET /complaints/{id}
# ─────────────────────────────────────────────────────────────────────────────
@router.get("/{id}", response_model=ComplaintResponse)
def get_complaint_by_id(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    complaint = db.query(Complaint).filter(Complaint.id == id).first()
    if not complaint:
        raise HTTPException(status_code=404, detail="Complaint not found")
    if current_user.role.name == "Citizen" and complaint.citizen_id != current_user.id:
        is_linked = db.query(Complaint).filter(
            Complaint.duplicate_of_complaint_id == complaint.id,
            Complaint.citizen_id == current_user.id
        ).first() is not None
        if not is_linked:
            raise HTTPException(status_code=403, detail="Not authorized to view this complaint")
    user_role = current_user.role.name if current_user and hasattr(current_user, "role") and current_user.role else None
    return serialize_complaint(complaint, db, user_role=user_role)


# ─────────────────────────────────────────────────────────────────────────────
# GET /complaints/{id}/evidence — Phase 9 Hard Gate & Evidence Check Details
# ─────────────────────────────────────────────────────────────────────────────
@router.get("/{id}/evidence", response_model=EvidenceCheckResponse)
def get_complaint_evidence(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    complaint = db.query(Complaint).filter(Complaint.id == id).first()
    if not complaint:
        raise HTTPException(status_code=404, detail="Complaint not found")
    if current_user.role.name == "Citizen" and complaint.citizen_id != current_user.id:
        is_linked = db.query(Complaint).filter(
            Complaint.duplicate_of_complaint_id == complaint.id,
            Complaint.citizen_id == current_user.id
        ).first() is not None
        if not is_linked:
            raise HTTPException(status_code=403, detail="Not authorized to view this complaint")
    if not complaint.evidence_check:
        raise HTTPException(status_code=404, detail="Evidence check not found for this complaint")

    ev = complaint.evidence_check
    return {
        "verification_decision":    getattr(ev, "verification_decision", "VERIFIED") or "VERIFIED",
        "trust_score":              ev.trust_score,
        "trust_level":              ev.trust_level,
        "live_gps_provided":        ev.live_gps_provided,
        "exif_gps_found":           ev.exif_gps_found,
        "gps_distance_m":           ev.gps_distance_m,
        "gps_match":                ev.gps_match,
        "gps_accuracy":             getattr(ev, "gps_accuracy", None),
        "geo_status":               getattr(ev, "geo_status", "MATCH") or "MATCH",
        "timestamp_valid":          ev.timestamp_valid,
        "freshness_status":         getattr(ev, "freshness_status", "FRESH") or "FRESH",
        "vision_objects_detected":  ev.vision_objects_detected,
        "vision_agreement_score":   ev.vision_agreement_score,
        "semantic_match_status":    getattr(ev, "semantic_match_status", "MATCH") or "MATCH",
        "semantic_confidence":      getattr(ev, "semantic_confidence", 0.0) or 0.0,
        "image_category":           getattr(ev, "image_category", None),
        "is_reused_image":          getattr(ev, "is_reused_image", False) or False,
        "reused_complaint_id":      getattr(ev, "reused_complaint_id", None),
        "quality_check":            getattr(ev, "quality_check", None),
        "gate_reasons":             getattr(ev, "gate_reasons", None),
        "verification_details":     ev.verification_details,
    }


# ─────────────────────────────────────────────────────────────────────────────
# PUT /complaints/{id}/status  — officer status transitions
# ─────────────────────────────────────────────────────────────────────────────
@router.put("/{id}/status", response_model=ComplaintResponse)
def update_complaint_status(
    id: int,
    status_update: ComplaintStatusUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    complaint = db.query(Complaint).filter(Complaint.id == id).first()
    if not complaint:
        raise HTTPException(status_code=404, detail="Complaint not found")

    old_status = complaint.status
    new_status = status_update.status

    if current_user.role.name == "Citizen":
        if complaint.citizen_id != current_user.id:
            raise HTTPException(status_code=403, detail="Unauthorized")
        if new_status != "Closed":
            raise HTTPException(status_code=400, detail="Citizens can only transition status to 'Closed'")

    elif current_user.role.name == "Officer":
        officer = db.query(Officer).filter(Officer.user_id == current_user.id).first()
        if not officer or complaint.assigned_officer_id != officer.id:
            raise HTTPException(status_code=403, detail="Unauthorized: Officer is not assigned to this complaint")

        valid_transitions = {
            "Registered":  ["Accepted", "Closed"],
            "Accepted":    ["In Progress", "Closed"],
            "In Progress": ["Resolved", "Closed"],
            "Reopened":    ["In Progress", "Resolved"],
            "Resolved":    [],
        }
        if new_status not in valid_transitions.get(old_status, []):
            raise HTTPException(
                status_code=400,
                detail=f"Invalid transition from '{old_status}' to '{new_status}'"
            )
        if new_status == "Resolved":
            raise HTTPException(
                status_code=400,
                detail="Use the /resolve endpoint which requires a resolution photo upload."
            )

    complaint.status = new_status
    now = datetime.utcnow()
    if new_status in ["Accepted", "In Progress", "Resolved", "Closed"]:
        resp_deadline = complaint.response_sla_deadline or compute_response_sla_deadline(
            db, complaint.category_id, complaint.priority, complaint.created_at
        )
        if resp_deadline:
            complaint.response_sla_status = "Met" if now <= resp_deadline else "Breached"

    db.add(ComplaintStatusHistory(
        complaint_id=complaint.id,
        status=new_status,
        remarks=status_update.remarks or f"Status updated from {old_status} to {new_status}.",
        changed_by_user_id=current_user.id
    ))
    db.add(Notification(
        user_id=complaint.citizen_id,
        complaint_id=complaint.id,
        message=f"Your complaint #{complaint.id} status has changed to '{new_status}'.",
        notification_type="General",
    ))

    # Synchronize status to all linked child complaints
    duplicates = db.query(Complaint).filter(
        Complaint.duplicate_of_complaint_id == complaint.id
    ).all()
    for dup in duplicates:
        dup.status = new_status
        db.add(ComplaintStatusHistory(
            complaint_id=dup.id,
            status=new_status,
            remarks=status_update.remarks or f"Status updated to '{new_status}' via parent Complaint #{complaint.id}.",
            changed_by_user_id=current_user.id
        ))
        db.add(Notification(
            user_id=dup.citizen_id,
            complaint_id=dup.id,
            message=f"Update on your linked report #{dup.id}: Parent issue #{complaint.id} status is now '{new_status}'.",
            notification_type="General",
        ))
    db.commit()
    db.refresh(complaint)
    user_role = current_user.role.name if current_user and hasattr(current_user, "role") and current_user.role else None
    return serialize_complaint(complaint, db, user_role=user_role)


# ─────────────────────────────────────────────────────────────────────────────
# POST /complaints/{id}/resolve  — officer uploads resolution proof
# ─────────────────────────────────────────────────────────────────────────────
@router.post("/{id}/resolve", response_model=ComplaintResponse)
def resolve_complaint(
    id: int,
    remarks: str = Form(...),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_officer)
):
    complaint = db.query(Complaint).filter(Complaint.id == id).first()
    if not complaint:
        raise HTTPException(status_code=404, detail="Complaint not found")

    officer = db.query(Officer).filter(Officer.user_id == current_user.id).first()
    if not officer or complaint.assigned_officer_id != officer.id:
        raise HTTPException(status_code=403, detail="Unauthorized: You are not assigned to this complaint")

    # ── Basic validation before resolution (Phase 12 Requirements 3, 4, 5) ────
    # 1. Descriptive remediation notes validation
    clean_remarks = (remarks or "").strip()
    if len(clean_remarks) < 15:
        raise HTTPException(
            status_code=400,
            detail="Descriptive remediation notes are mandatory (minimum 15 characters) explaining the actual action taken."
        )

    placeholder_phrases = {
        "done", "fixed", "ok", "test", "resolved", "completed", "work done", "solved",
        "na", "n/a", "fine", "closed", "asdf", "repaired", "sorted", "no issue", "finished",
        "good", "done done", "problem solved", "action taken", "issue resolved", "fixed it",
        "checked and done", "work is done", "issue fixed", "all good", "nil", "none", "ok done"
    }
    normalized_rem = re.sub(r'[^\w\s]', '', clean_remarks.lower()).strip()
    words = [w for w in normalized_rem.split() if w]
    if (
        normalized_rem in placeholder_phrases
        or len(words) < 2
        or len(set(words)) < 2
        or re.match(r'^(.)\1+$', normalized_rem)
    ):
        raise HTTPException(
            status_code=400,
            detail="Descriptive remediation notes must explain the actual action taken. Generic placeholders, repetitive characters, or meaningless notes are rejected."
        )

    # 2. Mandatory photo proof validation
    if not file or not file.filename:
        raise HTTPException(
            status_code=400,
            detail="After-resolution photo proof is mandatory before a complaint can be marked Resolved."
        )

    file_ext = os.path.splitext(file.filename or "resolution.jpg")[1].lower() or ".jpg"
    if file_ext not in [".jpg", ".jpeg", ".png", ".webp"]:
        raise HTTPException(
            status_code=400,
            detail="Invalid image format. Proof photo must be a valid JPG, PNG, or WEBP file."
        )

    contents = file.file.read()
    if len(contents) < 2048:
        raise HTTPException(
            status_code=400,
            detail="Resolution proof image is empty or too small (< 2KB). Please provide a valid, clear photograph of completed remediation."
        )

    # Verify image usability & integrity using PIL
    try:
        img = Image.open(io.BytesIO(contents))
        img.verify()
        img = Image.open(io.BytesIO(contents))
        width, height = img.size
        if width < 60 or height < 60:
            raise ValueError("Image dimensions too small")
    except Exception:
        raise HTTPException(
            status_code=400,
            detail="Resolution proof image file is corrupted, unreadable, or clearly unusable."
        )

    # Save verified resolution image
    unique_filename = f"resolution_{uuid.uuid4()}{file_ext}"
    os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
    file_path = os.path.join(settings.UPLOAD_DIR, unique_filename)

    with open(file_path, "wb") as buf:
        buf.write(contents)

    web_url = f"/static/uploads/{unique_filename}"
    is_verified, img_conf, res_quality, res_details = verify_resolution_evidence(
        image_path=file_path,
        category_name=complaint.category.name if complaint.category else "General Civic",
        resolution_remarks=clean_remarks,
        complaint_description=complaint.description or ""
    )

    db.add(ComplaintImage(
        complaint_id=complaint.id,
        image_url=web_url,
        image_type="Resolution",
        is_verified=is_verified,
        confidence_score=img_conf,
        quality_status=res_quality,
    ))

    # Move to Resolved — awaiting citizen verification
    complaint.status = "Resolved"
    complaint.citizen_verified = None  # Reset: citizen hasn't verified yet

    db.add(ComplaintStatusHistory(
        complaint_id=complaint.id,
        status="Resolved",
        remarks=remarks,
        changed_by_user_id=current_user.id
    ))

    # Requirement 2: Flag mismatches for manual review and prevent invalid evidence from being accepted as verified
    if not is_verified:
        db.add(ComplaintStatusHistory(
            complaint_id=complaint.id,
            status="Resolved",
            remarks=f"Resolution proof flagged for manual review: {res_details.get('details', 'Photo does not match reported resolution')}. Evidence is unverified.",
            changed_by_user_id=current_user.id
        ))

    # Notify Citizen to verify resolution
    db.add(Notification(
        user_id=complaint.citizen_id,
        complaint_id=complaint.id,
        message=(
            f"Complaint #{complaint.id} has been marked Resolved by "
            f"Officer {current_user.name}. Please verify and either "
            f"Approve (to close) or Reject (to reopen) the resolution."
        ),
        notification_type="Resolution",
    ))

    # Auto-resolve duplicates
    duplicates = db.query(Complaint).filter(
        Complaint.duplicate_of_complaint_id == complaint.id
    ).all()
    for dup in duplicates:
        if dup.status != "Resolved":
            dup.status = "Resolved"
            db.add(ComplaintStatusHistory(
                complaint_id=dup.id,
                status="Resolved",
                remarks=f"Resolution submitted on parent Complaint #{complaint.id}.",
                changed_by_user_id=current_user.id
            ))
            db.add(Notification(
                user_id=dup.citizen_id,
                complaint_id=dup.id,
                message=(
                    f"The issue you reported (linked to Complaint #{complaint.id}) has been marked Resolved. "
                    f"Your report #{dup.id} is now Resolved."
                ),
                notification_type="Resolution",
            ))

    db.commit()
    db.refresh(complaint)
    user_role = current_user.role.name if current_user and hasattr(current_user, "role") and current_user.role else None
    return serialize_complaint(complaint, db, user_role=user_role)


# ─────────────────────────────────────────────────────────────────────────────
# POST /complaints/{id}/verify-resolution  — citizen approves or rejects resolution
# ─────────────────────────────────────────────────────────────────────────────
@router.post("/{id}/verify-resolution", response_model=ComplaintResponse)
def citizen_verify_resolution(
    id: int,
    verify_in: CitizenVerifyResolutionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_citizen)
):
    complaint = db.query(Complaint).filter(Complaint.id == id).first()
    if not complaint:
        raise HTTPException(status_code=404, detail="Complaint not found")

    if complaint.citizen_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized to verify this complaint")

    if complaint.status != "Resolved":
        raise HTTPException(
            status_code=400,
            detail="Complaint must be in 'Resolved' status to verify."
        )

    complaint.citizen_verified = verify_in.approve
    complaint.citizen_feedback_rating = verify_in.feedback_rating
    complaint.citizen_feedback_remarks = verify_in.feedback_remarks

    if verify_in.approve:
        # ── Citizen APPROVES → Close complaint ────────────────────────────────
        complaint.status = "Closed"
        db.add(ComplaintStatusHistory(
            complaint_id=complaint.id,
            status="Closed",
            remarks=f"Citizen approved the resolution. Rating: {verify_in.feedback_rating}/5. "
                    f"Remarks: {verify_in.feedback_remarks or 'None'}",
            changed_by_user_id=current_user.id
        ))

        # Notify officer
        if complaint.assigned_officer_id:
            officer = db.query(Officer).filter(Officer.id == complaint.assigned_officer_id).first()
            if officer:
                officer_user = db.query(User).filter(User.id == officer.user_id).first()
                if officer_user:
                    db.add(Notification(
                        user_id=officer_user.id,
                        complaint_id=complaint.id,
                        message=(
                            f"✅ Citizen approved the resolution for Complaint #{complaint.id}. "
                            f"Rating: {verify_in.feedback_rating}/5. Complaint is now Closed."
                        ),
                        notification_type="General",
                    ))
    else:
        # ── Citizen REJECTS → Reopen complaint ────────────────────────────────
        complaint.status = "Reopened"
        complaint.reopen_count = (complaint.reopen_count or 0) + 1
        # Reset SLA deadlines on reopen (give a fresh window)
        complaint.sla_deadline = compute_resolution_sla_deadline(db, complaint.category_id, complaint.priority)
        complaint.response_sla_deadline = compute_response_sla_deadline(db, complaint.category_id, complaint.priority)
        complaint.sla_status = "Normal"
        complaint.response_sla_status = "Pending"
        complaint.is_escalated = False

        remarks = (
            f"Citizen rejected resolution and reopened the complaint. "
            f"Citizen remarks: {verify_in.feedback_remarks or 'None'} "
            f"(Reopen count: {complaint.reopen_count})"
        )
        db.add(ComplaintStatusHistory(
            complaint_id=complaint.id,
            status="Reopened",
            remarks=remarks,
            changed_by_user_id=current_user.id
        ))

        # Notify officer to re-address
        if complaint.assigned_officer_id:
            officer = db.query(Officer).filter(Officer.id == complaint.assigned_officer_id).first()
            if officer:
                officer_user = db.query(User).filter(User.id == officer.user_id).first()
                if officer_user:
                    db.add(Notification(
                        user_id=officer_user.id,
                        complaint_id=complaint.id,
                        message=(
                            f"🔁 Complaint #{complaint.id} has been REOPENED by the citizen. "
                            f"Reason: {verify_in.feedback_remarks or 'Not satisfied with resolution'}. "
                            f"Please re-address and submit a new resolution."
                        ),
                        notification_type="Reopen",
                    ))

    # Synchronize resolution approval / reopen to linked duplicates
    duplicates = db.query(Complaint).filter(
        Complaint.duplicate_of_complaint_id == complaint.id
    ).all()
    for dup in duplicates:
        dup.status = complaint.status
        dup.citizen_verified = complaint.citizen_verified
        db.add(ComplaintStatusHistory(
            complaint_id=dup.id,
            status=complaint.status,
            remarks=f"Parent Complaint #{complaint.id} was {'closed after citizen verification approval' if verify_in.approve else 'reopened following citizen review'}.",
            changed_by_user_id=current_user.id
        ))
        db.add(Notification(
            user_id=dup.citizen_id,
            complaint_id=dup.id,
            message=(
                f"Parent Complaint #{complaint.id} (linked to your report #{dup.id}) "
                f"has been {'Closed' if verify_in.approve else 'Reopened for officer re-inspection'}."
            ),
            notification_type="General" if verify_in.approve else "Reopen",
        ))

    db.commit()
    db.refresh(complaint)
    user_role = current_user.role.name if current_user and hasattr(current_user, "role") and current_user.role else None
    return serialize_complaint(complaint, db, user_role=user_role)


# ─────────────────────────────────────────────────────────────────────────────
# GET /complaints/{id}/evidence  — inspect evidence trust breakdown
# ─────────────────────────────────────────────────────────────────────────────
@router.get("/{id}/evidence")
def get_complaint_evidence(
    id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    complaint = db.query(Complaint).filter(Complaint.id == id).first()
    if not complaint:
        raise HTTPException(status_code=404, detail="Complaint not found")
    if current_user.role.name == "Citizen" and complaint.citizen_id != current_user.id:
        raise HTTPException(status_code=403, detail="Not authorized")

    ev = complaint.evidence_check
    if not ev:
        return {"message": "No evidence check record found for this complaint."}

    return {
        "complaint_id": id,
        "trust_score": ev.trust_score,
        "trust_level": ev.trust_level,
        "live_gps_provided": ev.live_gps_provided,
        "exif_gps_found": ev.exif_gps_found,
        "gps_distance_m": ev.gps_distance_m,
        "gps_match": ev.gps_match,
        "vision_agreement_score": ev.vision_agreement_score,
        "vision_objects_detected": ev.vision_objects_detected,
        "timestamp_valid": ev.timestamp_valid,
        "verification_details": ev.verification_details,
        "created_at": ev.created_at,
    }
