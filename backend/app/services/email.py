"""
Email: address confirmation, password reset and complaint updates.

Works with any SMTP account. For Gmail, set SMTP_USER to the address and SMTP_PASSWORD to an
"app password" (https://myaccount.google.com/apppasswords). Without them, email is switched off
and everything else keeps working.

Updates go only to addresses their owner has confirmed. Anyone can type a stranger's address when
registering, and that person must not start receiving complaint mail.
"""
import hashlib
import logging
import smtplib
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from email.utils import formataddr
from typing import List, Optional, Tuple

from jose import JWTError, jwt
from sqlalchemy import event
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.core.database import SessionLocal
from backend.app.models.complaint import Notification
from backend.app.models.user import User

logger = logging.getLogger("civic.email")

CONFIRM, RESET = "confirm-email", "reset-password"
VALID_MINUTES = {CONFIRM: 3 * 24 * 60, RESET: 30}
MAX_PER_BATCH = 40  # keeps one deadline check from using up the daily allowance

# Seeded accounts: nobody owns these addresses here, but a stranger might.
DEMO_ADDRESSES = {"citizen@gmail.com"}
DEMO_DOMAINS = ("civicai.gov.in", "example.com")


def enabled() -> bool:
    return bool(settings.SMTP_USER and settings.SMTP_PASSWORD)


def can_receive(address: str) -> bool:
    address = address.lower()
    return address not in DEMO_ADDRESSES and address.rsplit("@", 1)[-1] not in DEMO_DOMAINS


def site_url() -> str:
    return (settings.SITE_URL or settings.BACKEND_CORS_ORIGINS[0]).rstrip("/")


def send(messages: List[Tuple[str, str, str]]) -> bool:
    """Sends [(address, subject, text)]. Returns whether all were accepted; never raises."""
    messages = [m for m in messages if can_receive(m[0])]
    if not messages or not enabled():
        return False
    try:
        with smtplib.SMTP_SSL(settings.SMTP_HOST, settings.SMTP_PORT, timeout=10) as server:
            server.login(settings.SMTP_USER, settings.SMTP_PASSWORD.replace(" ", ""))
            for address, subject, text in messages:
                mail = EmailMessage()
                mail["From"] = formataddr((settings.PROJECT_NAME, settings.EMAIL_FROM or settings.SMTP_USER))
                mail["To"] = address
                mail["Subject"] = subject
                mail.set_content(text)
                server.send_message(mail)
        return True
    except (smtplib.SMTPException, OSError, ValueError) as exc:
        logger.warning("Email was not sent: %s", type(exc).__name__)  # the message may contain addresses
        return False


# ── Links ────────────────────────────────────────────────────────────────────
def _fingerprint(user: User, purpose: str) -> str:
    # A reset link stops working once the password has changed, so it can be used only once.
    basis = user.hashed_password if purpose == RESET else user.email
    return hashlib.sha256(basis.encode()).hexdigest()[:16]


def _key(purpose: str) -> str:
    return f"{settings.SECRET_KEY}:{purpose}"  # a link token can never be used to sign in, or the reverse


def make_token(user: User, purpose: str) -> str:
    expires = datetime.now(timezone.utc) + timedelta(minutes=VALID_MINUTES[purpose])
    return jwt.encode({"sub": str(user.id), "fp": _fingerprint(user, purpose), "exp": expires},
                      _key(purpose), algorithm=settings.ALGORITHM)


def user_from_token(db: Session, token: str, purpose: str) -> Optional[User]:
    try:
        claims = jwt.decode(token, _key(purpose), algorithms=[settings.ALGORITHM])
        user = db.get(User, int(claims["sub"]))
    except (JWTError, KeyError, ValueError):
        return None
    return user if user and claims.get("fp") == _fingerprint(user, purpose) else None


def send_confirmation(user: User) -> bool:
    return send([(user.email, "Confirm your email", (
        f"Hello {user.name},\n\n"
        "Confirm this address to get updates about your complaints by email:\n\n"
        f"{site_url()}/confirm-email?token={make_token(user, CONFIRM)}\n\n"
        "The link works for 3 days. If you did not create a CivicAI account, ignore this email.\n"
    ))])


def send_reset(user: User) -> bool:
    return send([(user.email, "Reset your password", (
        f"Hello {user.name},\n\n"
        "Use this link to choose a new password:\n\n"
        f"{site_url()}/reset-password?token={make_token(user, RESET)}\n\n"
        "The link works once, for 30 minutes. If you did not ask for this, ignore this email. "
        "Your password stays the same.\n"
    ))])


# ── Complaint updates: every in-app notification is also emailed ─────────────
def _deliver(notices: List[Tuple[int, str]]) -> None:
    by_user = defaultdict(list)
    for user_id, message in notices:
        by_user[user_id].append(message)
    with SessionLocal() as db:
        users = db.query(User).filter(
            User.id.in_(by_user), User.email_verified_at.isnot(None), User.status == "Active").all()
        mails = [(user.email, "Update on your complaints", (
            f"Hello {user.name},\n\n" + "\n\n".join(by_user[user.id]) +
            f"\n\nSee the details: {site_url()}/{user.role.name.lower()}/dashboard\n"
        )) for user in users[:MAX_PER_BATCH]]
    send(mails)


@event.listens_for(SessionLocal, "after_flush")
def _collect(session: Session, _context) -> None:
    if enabled():
        for item in session.new:
            if isinstance(item, Notification):
                session.info.setdefault("notices", []).append((item.user_id, item.message))


@event.listens_for(SessionLocal, "after_commit")
def _send_collected(session: Session) -> None:
    notices = session.info.pop("notices", None)
    if notices:
        try:
            _deliver(notices)
        except Exception as exc:  # the change is already saved: a mail problem must not turn it into an error
            logger.warning("Updates were not emailed: %s", type(exc).__name__)


@event.listens_for(SessionLocal, "after_rollback")
def _forget(session: Session) -> None:
    session.info.pop("notices", None)
