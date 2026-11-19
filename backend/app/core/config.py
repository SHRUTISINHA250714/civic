import os
from typing import List, Optional
from pydantic_settings import BaseSettings
from pydantic import AnyHttpUrl

class Settings(BaseSettings):
    API_V1_STR: str = "/api/v1"
    PROJECT_NAME: str = "CivicAI Karnataka"
    
    # JWT & Security
    SECRET_KEY: str = "karnataka_civic_grievance_management_ai_secret_key_2026"
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24  # 1 day
    
    # Database
    DATABASE_URL: str = "postgresql://postgres:postgres@localhost:5432/civic_karnataka"
    
    @property
    def SQLALCHEMY_DATABASE_URI(self) -> str:
        url = self.DATABASE_URL
        if not url:
            return url
        # Fix legacy postgres:// schema prefix (e.g. from Neon) for SQLAlchemy 2.0
        if url.startswith("postgres://"):
            url = url.replace("postgres://", "postgresql://", 1)
        # Enforce sslmode=require for Neon / remote PostgreSQL if not present
        if "localhost" not in url and "127.0.0.1" not in url and "sslmode" not in url:
            sep = "&" if "?" in url else "?"
            url = f"{url}{sep}sslmode=require"
        return url
    
    # CORS Origins
    BACKEND_CORS_ORIGINS: List[str] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]
    
    # Image uploads settings (resolved to absolute path regardless of launch CWD)
    ROOT_PROJECT_DIR: str = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
    UPLOAD_DIR: str = os.path.join(ROOT_PROJECT_DIR, "static", "uploads")
    
    # AI models settings
    SENTENCE_TRANSFORMER_MODEL: str = "all-MiniLM-L6-v2"
    YOLO_MODEL: str = "CivicAI_YOLO11n_best.pt"  # Specialized civic hazard detection
    GEMINI_API_KEY: Optional[str] = None
    
    # Hugging Face Vision Provider settings (Qwen2.5-VL-3B-Instruct)
    HUGGINGFACE_API_KEY: Optional[str] = None
    HF_TOKEN: Optional[str] = None
    HUGGINGFACE_VISION_MODEL: str = "Qwen/Qwen2.5-VL-3B-Instruct"
    VISION_PROVIDER: str = "both"  # "both" (compare both), "qwen", "gemini"
    
    class Config:
        case_sensitive = True
        env_file = ".env"
        extra = "allow"

settings = Settings()

# Ensure directories exist
os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
