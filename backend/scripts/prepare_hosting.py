"""
One-off steps before the first hosted deployment. Safe to run again: finished work is skipped.

    python backend/scripts/prepare_hosting.py            shows what would be done
    python backend/scripts/prepare_hosting.py --apply    does it

1. Stores a sentence embedding for every complaint, so duplicate checks don't recompute them.
2. Copies uploads from this computer into the database, photos shrunk and without EXIF.
"""
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from backend.app.core.config import settings  # noqa: E402
from backend.app.core.database import SessionLocal  # noqa: E402
from backend.app.models.complaint import Complaint, ComplaintImage  # noqa: E402
from backend.app.models.system import MediaFile  # noqa: E402
from backend.app.services import storage  # noqa: E402
from backend.app.services.duplicate import store_embedding  # noqa: E402

FOLDERS = [settings.UPLOAD_DIR, os.path.join(settings.ROOT_PROJECT_DIR, "backend", "static", "uploads")]


def prepare(name: str):
    """(name, content type, bytes to store or None, reason)"""
    ext = os.path.splitext(name)[1].lower()
    if ext not in storage.MEDIA_TYPES:
        return name, None, None, "unsupported type"
    path = next((p for p in (os.path.join(f, name) for f in FOLDERS) if os.path.isfile(p)), None)
    if path is None:
        return name, None, None, "missing"
    data = Path(path).read_bytes()
    if ext not in storage.IMAGE_TYPES:
        return name, storage.MEDIA_TYPES[ext], data, "ok"
    try:
        return name, "image/jpeg", storage.shrink_photo(data), "ok"
    except Exception:
        return name, None, None, "unreadable"


def main(apply: bool) -> None:
    db = SessionLocal()
    try:
        todo = db.query(Complaint).filter(Complaint.embedding.is_(None)).all()
        print(f"Complaints without an embedding: {len(todo)}")
        if apply:
            for complaint in todo:
                store_embedding(complaint)
            db.commit()

        urls = [u for (u,) in db.query(ComplaintImage.image_url)] + [u for (u,) in db.query(Complaint.audio_url)]
        names = {os.path.basename(u.replace("\\", "/")) for u in urls if u}
        names -= {n for (n,) in db.query(MediaFile.name)}
        print(f"Uploads not in the database yet: {len(names)}")

        total, skipped = 0, {}
        with ThreadPoolExecutor(4) as pool:
            # The old name is kept, so links stored on complaints still work.
            for name, content_type, data, reason in pool.map(prepare, sorted(names)):
                if data is None:
                    skipped[reason] = skipped.get(reason, 0) + 1
                    continue
                total += len(data)
                if apply:
                    db.add(MediaFile(name=name, content_type=content_type, size=len(data), data=data))
                    db.commit()
        print(f"{'Copied' if apply else 'Would copy'} {total / 1e6:.1f} MB; skipped: {skipped or 'none'}")
        if not apply:
            print("Nothing was changed. Run again with --apply to do it.")
    finally:
        db.close()


if __name__ == "__main__":
    main("--apply" in sys.argv)
