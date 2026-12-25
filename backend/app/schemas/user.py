from pydantic import BaseModel, EmailStr, Field
from typing import Optional
from datetime import datetime

class RoleBase(BaseModel):
    name: str

class RoleResponse(RoleBase):
    id: int
    class Config:
        from_attributes = True

class UserBase(BaseModel):
    name: str
    email: EmailStr
    phone: Optional[str] = None

class UserCreate(UserBase):
    password: str = Field(min_length=8, max_length=72)  # bcrypt ignores anything past 72 bytes
    role_name: str = "Citizen"

class UserLogin(BaseModel):
    email: EmailStr
    password: str

class EmailRequest(BaseModel):
    email: EmailStr

class LinkToken(BaseModel):
    token: str = Field(max_length=1000)

class PasswordReset(LinkToken):
    password: str = Field(min_length=8, max_length=72)

class ProfileEdit(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    password: Optional[str] = Field(None, min_length=8, max_length=72)

class UserResponse(UserBase):
    id: int
    role_id: int
    role: RoleResponse
    status: str
    email_confirmed: bool = False
    created_at: datetime
    
    class Config:
        from_attributes = True

class Token(BaseModel):
    access_token: str
    token_type: str
    role: str
    user_id: int
    name: str
    email: str

class TokenData(BaseModel):
    email: Optional[str] = None
    role: Optional[str] = None
    user_id: Optional[int] = None

class OfficerCreate(UserBase):
    password: str = Field(min_length=8, max_length=72)
    department_id: int

class OfficerResponse(BaseModel):
    id: int
    user_id: int
    user: UserBase
    department_id: int
    department_name: str
    status: str
    
    class Config:
        from_attributes = True
