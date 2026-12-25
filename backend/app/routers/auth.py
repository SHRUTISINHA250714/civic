from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import func
from sqlalchemy.orm import Session
from datetime import datetime, timedelta

from backend.app.core.database import get_db
from backend.app.core.security import verify_password, get_password_hash, create_access_token
from backend.app.core.config import settings
from backend.app.models.user import User, Role
from backend.app.services import email as mailer
from backend.app.services.limits import client_ip, rate_limit
from backend.app.schemas.user import EmailRequest, LinkToken, PasswordReset, ProfileEdit, Token, UserCreate, UserResponse
from backend.app.routers.deps import INACTIVE_OFFICER, get_current_active_user, is_inactive_officer

router = APIRouter(prefix="/auth", tags=["Authentication"])

@router.post("/register", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def register_user(user_in: UserCreate, request: Request, db: Session = Depends(get_db)):
    """Citizen sign-up. Officer and administrator accounts are created by an administrator."""
    if user_in.role_name != "Citizen":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only citizen accounts can be registered here. Officer accounts are created by an administrator."
        )
    rate_limit(db, f"register:{client_ip(request)}", limit=20, seconds=3600)

    email = user_in.email.strip().lower()
    if db.query(User.id).filter(func.lower(User.email) == email).first():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Email already registered"
        )
    role = db.query(Role).filter(Role.name == "Citizen").one()

    # Hash password
    hashed_password = get_password_hash(user_in.password)
    
    # Create user
    db_user = User(
        name=user_in.name,
        email=email,
        hashed_password=hashed_password,
        role_id=role.id,
        phone=user_in.phone,
        status="Active"
    )
    db.add(db_user)
    db.commit()
    db.refresh(db_user)
    mailer.send_confirmation(db_user)
    return db_user

@router.post("/login", response_model=Token)
def login(request: Request, form_data: OAuth2PasswordRequestForm = Depends(), db: Session = Depends(get_db)):
    email = form_data.username.strip().lower()
    # One limit per account and one per address: together they stop password guessing.
    rate_limit(db, f"login:{email[:120]}:{client_ip(request)}", limit=10, seconds=300)
    rate_limit(db, f"login-ip:{client_ip(request)}", limit=60, seconds=300)
    # OAuth2PasswordRequestForm uses form_data.username for email
    user = db.query(User).filter(func.lower(User.email) == email).first()
    if not user or not verify_password(form_data.password, user.hashed_password):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    elif user.status != "Active":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Inactive user account"
        )
    elif is_inactive_officer(user):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=INACTIVE_OFFICER)
        
    # Generate Token
    access_token_expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    access_token = create_access_token(
        subject=user.email, expires_delta=access_token_expires
    )
    
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "role": user.role.name,
        "user_id": user.id,
        "name": user.name,
        "email": user.email
    }

def _require_email() -> None:
    if not mailer.enabled():
        raise HTTPException(status_code=503, detail="Email is not available on this site yet. Please contact an administrator.")


@router.post("/forgot-password")
def forgot_password(request_in: EmailRequest, request: Request, db: Session = Depends(get_db)):
    _require_email()
    address = request_in.email.strip().lower()
    rate_limit(db, f"forgot-ip:{client_ip(request)}", limit=10, seconds=3600)
    rate_limit(db, f"forgot:{address[:120]}", limit=3, seconds=3600)
    user = db.query(User).filter(func.lower(User.email) == address, User.status == "Active").first()
    if user:
        mailer.send_reset(user)
    # The same answer either way, so this cannot be used to find out who has an account.
    return {"message": "If that address has an account, a link to choose a new password is on its way."}


@router.post("/reset-password")
def reset_password(reset: PasswordReset, request: Request, db: Session = Depends(get_db)):
    rate_limit(db, f"reset-ip:{client_ip(request)}", limit=20, seconds=3600)
    user = mailer.user_from_token(db, reset.token, mailer.RESET)
    if not user or user.status != "Active":
        raise HTTPException(status_code=400, detail="This link has expired or was already used. Please ask for a new one.")
    user.hashed_password = get_password_hash(reset.password)
    user.email_verified_at = user.email_verified_at or datetime.utcnow()  # the link reached its owner
    db.commit()
    return {"message": "Your password has been changed. Please sign in."}


@router.post("/send-confirmation")
def send_confirmation(db: Session = Depends(get_db), current_user: User = Depends(get_current_active_user)):
    _require_email()
    if not mailer.can_receive(current_user.email):
        raise HTTPException(status_code=400, detail="Demo accounts cannot receive email.")
    rate_limit(db, f"confirm:{current_user.id}", limit=3, seconds=3600)
    if not mailer.send_confirmation(current_user):
        raise HTTPException(status_code=502, detail="The email could not be sent. Please try again later.")
    return {"message": "We sent you a link. Please check your inbox and spam folder."}


@router.post("/confirm-email")
def confirm_email(link: LinkToken, request: Request, db: Session = Depends(get_db)):
    rate_limit(db, f"confirm-ip:{client_ip(request)}", limit=30, seconds=3600)
    user = mailer.user_from_token(db, link.token, mailer.CONFIRM)
    if not user:
        raise HTTPException(status_code=400, detail="This link has expired. Please ask for a new one from your dashboard.")
    user.email_verified_at = user.email_verified_at or datetime.utcnow()
    db.commit()
    return {"message": "Your email is confirmed. Updates on your complaints will also be sent there."}


@router.get("/me", response_model=UserResponse)
def read_users_me(current_user: User = Depends(get_current_active_user)):
    return current_user

@router.put("/profile", response_model=UserResponse)
def update_profile(profile: ProfileEdit, current_user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    if profile.name is not None:
        current_user.name = profile.name
    if profile.phone is not None:
        current_user.phone = profile.phone
    if profile.password is not None:
        current_user.hashed_password = get_password_hash(profile.password)
        
    db.add(current_user)
    db.commit()
    db.refresh(current_user)
    return current_user
