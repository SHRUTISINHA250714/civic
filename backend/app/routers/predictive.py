from typing import Optional

from fastapi import APIRouter, Depends
from pydantic import BaseModel

from backend.app.models.user import User
from backend.app.routers.deps import get_current_active_user
from backend.app.services import predictive

router = APIRouter(prefix="/predictive", tags=["Forecasts"])


class EstimateRequest(BaseModel):
    category: str
    ward: Optional[str] = None  # a ward name or a full address
    priority: str = "Medium"


@router.get("/overview")
def get_overview(current_user: User = Depends(get_current_active_user)):
    """14-day volume forecast, wards to watch, delay risk by kind of issue, and how accurate each one is."""
    return predictive.overview()


@router.post("/estimate")
def estimate(req: EstimateRequest, current_user: User = Depends(get_current_active_user)):
    """How often similar complaints were still open 30+ days after being filed."""
    return predictive.estimate(req.category, req.ward, req.priority)
