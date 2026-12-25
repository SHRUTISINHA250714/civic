import os
from typing import Annotated, List, Optional

from pydantic import field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
ON_VERCEL = bool(os.environ.get("VERCEL"))

# This value was committed to the repository, so anyone can sign a valid token with it.
PUBLISHED_SECRET = "karnataka_civic_grievance_management_ai_secret_key_2026"


class Settings(BaseSettings):
    # Absolute path: a relative ".env" is silently missed when the server is started from
    # another folder, which then falls back to a local database and the published secret.
    model_config = SettingsConfigDict(
        case_sensitive=True, env_file=os.path.join(ROOT_DIR, ".env"), extra="ignore"
    )

    API_V1_STR: str = "/api/v1"
    PROJECT_NAME: str = "CivicAI Karnataka"

    # "production" refuses to start with an unsafe configuration (see validate_for_production).
    ENVIRONMENT: str = "production" if ON_VERCEL else "development"

    # JWT & security
    SECRET_KEY: str = PUBLISHED_SECRET
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 24
    CRON_SECRET: Optional[str] = None

    # Database
    DATABASE_URL: str = "postgresql://postgres:postgres@localhost:5432/civic_karnataka"

    @property
    def SQLALCHEMY_DATABASE_URI(self) -> str:
        url = self.DATABASE_URL.strip()
        if url.startswith("postgres://"):
            url = url.replace("postgres://", "postgresql://", 1)
        if url and "localhost" not in url and "127.0.0.1" not in url and "sslmode" not in url:
            url = f"{url}{'&' if '?' in url else '?'}sslmode=require"
        return url

    # Comma-separated in the environment: https://app.example.com,https://www.example.com
    BACKEND_CORS_ORIGINS: Annotated[List[str], NoDecode] = [
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]

    @field_validator("BACKEND_CORS_ORIGINS", mode="before")
    @classmethod
    def _split_origins(cls, value):
        if isinstance(value, str):
            parts = value.strip().strip("[]").split(",")
            return [p.strip().strip("\"'").rstrip("/") for p in parts if p.strip()]
        return value

    # Uploads: "local" keeps files on disk; "database" keeps them in Postgres, for hosts
    # whose disk is wiped on restart (Vercel, Render free).
    STORAGE_BACKEND: str = "database" if ON_VERCEL else "local"
    ROOT_PROJECT_DIR: str = ROOT_DIR
    UPLOAD_DIR: str = "/tmp/civic-uploads" if ON_VERCEL else os.path.join(ROOT_DIR, "static", "uploads")
    MAX_UPLOAD_MB: int = 10

    # Hosted AI (all optional; every feature has a local fallback)
    GROQ_API_KEY: Optional[str] = None
    GROQ_TEXT_MODEL: str = "openai/gpt-oss-120b"
    GROQ_VISION_MODEL: str = "qwen/qwen3.8-27b"
    GROQ_SPEECH_MODEL: str = "whisper-large-v3"
    GEMINI_API_KEY: Optional[str] = None
    GEMINI_MODEL: str = "gemini-flash-lite-latest"
    GEMINI_BACKUP_MODEL: str = "gemini-flash-latest"

    # Email (optional). For Gmail use an app password: https://myaccount.google.com/apppasswords
    SMTP_HOST: str = "smtp.gmail.com"
    SMTP_PORT: int = 465
    SMTP_USER: Optional[str] = None
    SMTP_PASSWORD: Optional[str] = None
    EMAIL_FROM: Optional[str] = None  # when it differs from SMTP_USER
    SITE_URL: Optional[str] = None    # for links in emails; default: the first of BACKEND_CORS_ORIGINS

    def validate_for_production(self) -> None:
        if self.ENVIRONMENT != "production":
            return
        if self.SECRET_KEY == PUBLISHED_SECRET or len(self.SECRET_KEY) < 32:
            raise RuntimeError(
                "SECRET_KEY must be a private random value in production. "
                'Generate one with: python -c "import secrets; print(secrets.token_urlsafe(48))"'
            )


settings = Settings()
settings.validate_for_production()

os.makedirs(settings.UPLOAD_DIR, exist_ok=True)
