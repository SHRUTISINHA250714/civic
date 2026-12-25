from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import jwt, JWTError
from sqlalchemy.orm import Session, joinedload
from backend.app.core.config import settings
from backend.app.core.database import get_db
from backend.app.schemas.user import TokenData
from backend.app.models.user import User

# OAuth2 scheme, pointing to login endpoint
oauth2_scheme = OAuth2PasswordBearer(
    tokenUrl=f"{settings.API_V1_STR}/auth/login"
)

INACTIVE_OFFICER = "This officer account is inactive. Please contact an administrator."


def is_inactive_officer(user: User) -> bool:
    return bool(user.officer_profile and user.officer_profile.status == "Inactive")


def get_current_user(
    db: Session = Depends(get_db),
    token: str = Depends(oauth2_scheme)
) -> User:
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    try:
        payload = jwt.decode(
            token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM]
        )
        email: str = payload.get("sub")
        if email is None:
            raise credentials_exception
        token_data = TokenData(email=email)
    except JWTError:
        raise credentials_exception
        
    try:
        user = db.query(User).options(joinedload(User.role), joinedload(User.officer_profile)).filter(User.email == token_data.email).first()
    except Exception:
        # Transient connection drop (e.g. Neon wakeup / reconnect)
        try:
            db.rollback()
            user = db.query(User).options(joinedload(User.role), joinedload(User.officer_profile)).filter(User.email == token_data.email).first()
        except Exception:
            raise credentials_exception

    if not user:
        raise credentials_exception
    return user

def get_current_active_user(
    current_user: User = Depends(get_current_user)
) -> User:
    if current_user.status != "Active":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Inactive or suspended user"
        )
    if is_inactive_officer(current_user):
        # 401 ends the session in the browser, so access stops at once and not when the token expires.
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=INACTIVE_OFFICER)
    return current_user

def get_current_citizen(
    current_user: User = Depends(get_current_active_user)
) -> User:
    if current_user.role.name != "Citizen":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operation not permitted: Citizen role required"
        )
    return current_user

def get_current_officer(
    current_user: User = Depends(get_current_active_user)
) -> User:
    if current_user.role.name != "Officer":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operation not permitted: Officer role required"
        )
    return current_user

def get_current_admin(
    current_user: User = Depends(get_current_active_user)
) -> User:
    if current_user.role.name != "Admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Operation not permitted: Administrator role required"
        )
    return current_user
