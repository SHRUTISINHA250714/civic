"""
Where uploaded photos and recordings live.

STORAGE_BACKEND=local     files in UPLOAD_DIR (development, or a server with a disk)
STORAGE_BACKEND=database  rows in `media_files` (hosts whose disk is wiped, e.g. Vercel)

Either way the rest of the app stores and serves the same URL: /static/uploads/<name>.

Upload flow: receive() writes a temporary file and validates it, the AI checks read that
original (they need its EXIF data), then keep() stores a smaller copy without EXIF, so a
photo's embedded GPS position and camera details are never published.
"""
import os
import uuid
from io import BytesIO
from typing import NamedTuple, Optional

from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.models.system import MediaFile

Image.MAX_IMAGE_PIXELS = 60_000_000  # refuse decompression bombs

URL_PREFIX = "/static/uploads/"
MAX_SIDE = 1600

IMAGE_TYPES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
               ".webp": "image/webp", ".avif": "image/avif"}
AUDIO_TYPES = {".webm": "audio/webm", ".wav": "audio/wav", ".ogg": "audio/ogg", ".mp3": "audio/mpeg",
               ".m4a": "audio/mp4", ".mp4": "audio/mp4"}
MEDIA_TYPES = {**IMAGE_TYPES, **AUDIO_TYPES}


class Media(NamedTuple):
    data: bytes
    content_type: str


def receive(upload: UploadFile, kind: str, prefix: str = "") -> str:
    """Validates an upload ("image" or "audio") and returns the path of a temporary copy."""
    allowed = IMAGE_TYPES if kind == "image" else AUDIO_TYPES
    ext = os.path.splitext(upload.filename or "")[1].lower() or (".jpg" if kind == "image" else ".webm")
    if ext not in allowed:
        wanted = "a JPG, PNG or WEBP photo" if kind == "image" else "a WEBM, OGG, MP3, M4A or WAV recording"
        raise HTTPException(status_code=400, detail=f"That file type is not supported. Please upload {wanted}.")

    limit = settings.MAX_UPLOAD_MB * 1024 * 1024
    data = upload.file.read(limit + 1)
    if len(data) > limit:
        raise HTTPException(status_code=413, detail=f"The file is larger than {settings.MAX_UPLOAD_MB} MB.")
    if not data:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")
    if kind == "image":
        try:
            with Image.open(BytesIO(data)) as image:
                image.load()
        except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
            raise HTTPException(status_code=400, detail="The photo is corrupted or unreadable. Please upload another one.")

    path = os.path.join(settings.UPLOAD_DIR, f"{prefix}{uuid.uuid4()}{ext}")
    with open(path, "wb") as handle:
        handle.write(data)
    return path


def shrink_photo(data: bytes) -> bytes:
    with Image.open(BytesIO(data)) as opened:
        image = ImageOps.exif_transpose(opened).convert("RGB")
    image.thumbnail((MAX_SIDE, MAX_SIDE))
    buffer = BytesIO()
    image.save(buffer, format="JPEG", quality=80, optimize=True)
    return buffer.getvalue()


def keep(db: Session, path: str) -> str:
    """Moves a temporary upload into permanent storage and returns its URL. The caller commits."""
    stem, ext = os.path.splitext(os.path.basename(path))
    with open(path, "rb") as handle:
        data = handle.read()
    if ext.lower() in IMAGE_TYPES:
        data, ext = shrink_photo(data), ".jpg"
    name = f"{stem}{ext.lower()}"

    discard(path)
    if settings.STORAGE_BACKEND == "database":
        put(db, name, data)
    else:
        with open(os.path.join(settings.UPLOAD_DIR, name), "wb") as handle:
            handle.write(data)
    return URL_PREFIX + name


def put(db: Session, name: str, data: bytes) -> None:
    ext = os.path.splitext(name)[1].lower()
    db.add(MediaFile(name=name, content_type=MEDIA_TYPES.get(ext, "application/octet-stream"),
                     size=len(data), data=data))


def discard(path: Optional[str]) -> None:
    if path and os.path.exists(path):
        try:
            os.remove(path)
        except OSError:
            pass


def read(db: Session, url_or_name: str) -> Optional[Media]:
    name = os.path.basename(url_or_name.replace("\\", "/"))
    ext = os.path.splitext(name)[1].lower()
    if ext not in MEDIA_TYPES:
        return None
    path = os.path.join(settings.UPLOAD_DIR, name)
    if os.path.isfile(path):
        with open(path, "rb") as handle:
            return Media(handle.read(), MEDIA_TYPES[ext])
    row = db.get(MediaFile, name)
    return Media(row.data, row.content_type) if row else None
