import logging
import sys
from pathlib import Path

# Lets `backend.app...` imports work whichever folder the server is started from.
ROOT_DIR = Path(__file__).resolve().parent.parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from fastapi import Depends, FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.database import get_db
from backend.app.routers import auth, complaints, dashboard, notifications, officers, predictive
from backend.app.services import ai_gateway, email, storage

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")

app = FastAPI(
    title=settings.PROJECT_NAME,
    description="Smart civic grievance management for Bengaluru: reporting, routing, evidence checks and SLA tracking.",
    version="2.0.0",
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
)

app.add_middleware(GZipMiddleware, minimum_size=1024)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.BACKEND_CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
    max_age=86400,  # browsers can reuse the permission check instead of repeating it before every call
)

for module in (auth, complaints, dashboard, officers, notifications, predictive):
    app.include_router(module.router, prefix=settings.API_V1_STR)


@app.get(storage.URL_PREFIX + "{filename}", include_in_schema=False)
def uploaded_file(response=Depends(complaints.stream_media)):
    """Older links point straight at /static/uploads/<name>."""
    return response


@app.get("/")
def read_root():
    return {"message": "CivicAI Karnataka API", "docs": "/docs"}


@app.get("/health")
def health(db: Session = Depends(get_db)):
    """For uptime checks: is the database reachable, and which AI providers have a key?"""
    try:
        db.execute(text("SELECT 1"))
    except SQLAlchemyError:
        raise HTTPException(status_code=503, detail="Database unavailable")
    return {"status": "ok", "ai_providers": ai_gateway.configured(), "storage": settings.STORAGE_BACKEND,
            "email": email.enabled()}
