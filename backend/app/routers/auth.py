from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy import func
from sqlalchemy.orm import Session
from datetime import timedelta

from backend.app.core.database import get_db
from backend.app.core.security import verify_password, get_password_hash, create_access_token
from backend.app.core.config import settings
from backend.app.models.user import User, Role
from backend.app.services.limits import client_ip, rate_limit
from backend.app.schemas.user import UserCreate, Token, UserResponse, ProfileEdit
from backend.app.routers.deps import get_current_active_user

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
