"""
Changes a user's password. It is typed at a prompt, so it stays out of the shell history.

    python backend/scripts/set_password.py admin@civicai.gov.in
"""
import getpass
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from backend.app.core.database import SessionLocal  # noqa: E402
from backend.app.core.security import get_password_hash  # noqa: E402
from backend.app.models.user import User  # noqa: E402


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.email == sys.argv[1].strip().lower()).first()
        if not user:
            sys.exit("No user has that email.")
        password = getpass.getpass("New password: ")
        if not 8 <= len(password.encode()) <= 72:
            sys.exit("The password must be 8 to 72 characters long.")
        if password != getpass.getpass("Type it again: "):
            sys.exit("The two passwords are different. Nothing was changed.")
        user.hashed_password = get_password_hash(password)
        db.commit()
        print("Password changed.")
    finally:
        db.close()


if __name__ == "__main__":
    main()
