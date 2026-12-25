from pydantic import BaseModel
from typing import Dict, List, Optional
from datetime import datetime

class ComplaintImageResponse(BaseModel):
    id: int
    image_url: str
    image_type: str
    is_verified: bool
    confidence_score: float
    bounding_boxes: Optional[str] = None
    quality_status: Optional[str] = None
    perceptual_hash: Optional[str] = None
    created_at: datetime
    
    class Config:
        from_attributes = True

class ComplaintStatusHistoryResponse(BaseModel):
    id: int
    status: str
    remarks: Optional[str] = None
    changed_by_name: str
    created_at: datetime
    
    class Config:
        from_attributes = True

class AIPredictionResponse(BaseModel):
    id: int
    predicted_category_name: str
    category_confidence: float
    predicted_priority: str
    priority_confidence: float
    translation_time: float
    transcription_used: bool = False
    created_at: datetime
    
    class Config:
        from_attributes = True

class EvidenceCheckResponse(BaseModel):
    """Multimodal Evidence Trust Score & Hard Gate Verification summary."""
    verification_decision: str = "VERIFIED"     # VERIFIED, PARTIALLY_VERIFIED, MANUAL_REVIEW, SUSPICIOUS, REJECTED
    image_verification_result: Optional[str] = "Image matches complaint"
    trust_score: float
    trust_level: str                            # High, Medium, Low, Suspicious
    live_gps_provided: bool
    exif_gps_found: bool
    gps_distance_m: Optional[float] = None
    gps_match: bool
    gps_accuracy: Optional[float] = None
    geo_status: str = "MATCH"                   # MATCH, MISMATCH, EXIF_MISSING, SUSPICIOUS
    timestamp_valid: bool
    freshness_status: str = "FRESH"             # FRESH, STALE, FUTURE, UNKNOWN
    vision_objects_detected: str                # JSON list string
    vision_agreement_score: float
    semantic_match_status: str = "MATCH"        # MATCH, PARTIAL_MATCH, MISMATCH, UNKNOWN
    semantic_confidence: float = 0.0
    image_category: Optional[str] = None
    is_reused_image: bool = False
    reused_complaint_id: Optional[int] = None
    quality_check: Optional[str] = None
    gate_reasons: Optional[str] = None
    verification_details: Optional[str] = None
    
    class Config:
        from_attributes = True

class SLASummaryResponse(BaseModel):
    """SLA tracking summary (Response & Resolution SLAs)."""
    # Resolution SLA (Primary SLA)
    sla_deadline: Optional[str] = None
    sla_status: str                 # Normal, Warning, Breached
    is_escalated: bool
    pct_elapsed: float              # 0-100
    hours_remaining: Optional[float] = None
    sla_duration_hours: Optional[float] = None
    sla_duration_str: Optional[str] = None
    time_remaining_str: Optional[str] = None
    resolution_sla_status: Optional[str] = "On Track"
    is_breached: Optional[bool] = False
    predictive_early_warning: Optional[bool] = False
    predictive_breach_prob: Optional[float] = None
    predictive_message: Optional[str] = None
    recommended_action: Optional[str] = None
    hours_overdue: Optional[float] = None
    escalation_level: Optional[int] = None
    escalation_stage: Optional[str] = None

    # Response SLA
    response_sla_deadline: Optional[str] = None
    response_sla_duration_hours: Optional[float] = None
    response_sla_duration_str: Optional[str] = None
    response_hours_remaining: Optional[float] = None
    response_time_remaining_str: Optional[str] = None
    response_sla_status: Optional[str] = "Pending Response"
    response_is_breached: Optional[bool] = False

    # Explicit Resolution SLA aliases
    resolution_sla_deadline: Optional[str] = None
    resolution_sla_duration_hours: Optional[float] = None
    resolution_sla_duration_str: Optional[str] = None
    resolution_hours_remaining: Optional[float] = None


class CitizenVerifyResolutionRequest(BaseModel):
    """Citizen approves or rejects resolution."""
    approve: bool               # True = approve & close | False = reject & reopen
    feedback_rating: Optional[int] = None   # 1–5 stars
    feedback_remarks: Optional[str] = None

class ComplaintCreate(BaseModel):
    description: Optional[str] = None
    language: str = "English"  # English, Kannada, Hinglish, Voice
    location_latitude: float
    location_longitude: float
    location_address: Optional[str] = None

class ComplaintResponse(BaseModel):
    id: int
    citizen_id: int
    citizen_name: str
    category_id: int
    category_name: str
    department_id: int
    department_name: str
    description: str
    original_description: Optional[str] = None
    language: str
    detected_language: Optional[str] = None
    audio_url: Optional[str] = None
    location_latitude: float
    location_longitude: float
    location_address: Optional[str] = None
    status: str
    priority: str
    assigned_officer_id: Optional[int] = None
    assigned_officer_name: Optional[str] = None
    duplicate_of_complaint_id: Optional[int] = None
    
    # SLA (Resolution & Response SLAs)
    sla_deadline: Optional[str] = None
    sla_status: Optional[str] = "Normal"
    response_sla_deadline: Optional[str] = None
    response_sla_status: Optional[str] = "Pending"
    is_escalated: bool = False
    
    # Citizen verification
    citizen_verified: Optional[bool] = None
    citizen_feedback_rating: Optional[int] = None
    citizen_feedback_remarks: Optional[str] = None
    reopen_count: int = 0
    
    created_at: datetime
    updated_at: datetime
    
    images: List[ComplaintImageResponse] = []
    status_history: List[ComplaintStatusHistoryResponse] = []
    ai_prediction: Optional[AIPredictionResponse] = None
    evidence_check: Optional[EvidenceCheckResponse] = None
    image_verification_result: Optional[str] = None
    sla_summary: Optional[SLASummaryResponse] = None


    # Phase 10 Duplicate Tracking & Citizen UX fields
    is_duplicate: bool = False
    parent_complaint_id: Optional[int] = None
    child_report_id: Optional[int] = None
    parent_status: Optional[str] = None
    impact_count: int = 1
    message: Optional[str] = None
    parent_status_history: List[ComplaintStatusHistoryResponse] = []
    linked_reports_count: int = 0
    
    class Config:
        from_attributes = True

class ComplaintListItem(BaseModel):
    id: int
    category_name: str
    department_name: str
    description: Optional[str] = None
    location_address: Optional[str] = None
    status: str
    priority: str
    impact_count: int
    is_duplicate: bool
    citizen_verified: Optional[bool] = None
    created_at: datetime
    sla_summary: SLASummaryResponse

class ComplaintListResponse(BaseModel):
    items: List[ComplaintListItem]
    total: int
    page: int
    page_size: int
    counts: Dict[str, int]          # complaints per tab

class NearbyComplaint(BaseModel):
    """What the neighbourhood map shows: the issue, never who reported it."""
    id: int
    location_latitude: float
    location_longitude: float
    category_name: str
    status: str
    priority: str
    impact_count: Optional[int] = 1
    created_at: datetime

class DuplicateWarningResponse(BaseModel):
    is_duplicate: bool
    possible_duplicate: bool = False  # similar and close by, but only the citizen can tell
    duplicate_of_id: Optional[int] = None
    parent_complaint_id: Optional[int] = None
    similarity_score: float
    message: str
    parent_status: Optional[str] = None
    parent_category: Optional[str] = None
    parent_location: Optional[str] = None
    impact_count: Optional[int] = 1

class ComplaintStatusUpdate(BaseModel):
    status: str  # Accepted, In Progress, Resolved, Closed, Reopened
    remarks: Optional[str] = None

class NotificationListResponse(BaseModel):
    items: List["NotificationResponse"]
    unread: int

class NotificationResponse(BaseModel):
    id: int
    message: str
    is_read: bool
    complaint_id: Optional[int] = None
    notification_type: str = "General"
    created_at: datetime
    
    class Config:
        from_attributes = True
