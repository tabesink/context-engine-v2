from pydantic import BaseModel, Field, field_validator

from app.core.security import MAX_BCRYPT_PASSWORD_BYTES
from app.domain.models import UserRole


def _validate_bcrypt_password_length(password: str) -> str:
    if len(password.encode("utf-8")) > MAX_BCRYPT_PASSWORD_BYTES:
        raise ValueError("Password must be 72 UTF-8 bytes or fewer")
    return password


class AdminUserResponse(BaseModel):
    id: str
    username: str
    role: UserRole
    is_active: bool
    created_at: str | None = None


class CreateUserRequest(BaseModel):
    username: str = Field(min_length=3, max_length=128)
    password: str = Field(min_length=8, max_length=256)
    role: UserRole

    @field_validator("password")
    @classmethod
    def password_fits_bcrypt(cls, value: str) -> str:
        return _validate_bcrypt_password_length(value)


class UpdateUserRequest(BaseModel):
    role: UserRole


class ResetPasswordRequest(BaseModel):
    new_password: str = Field(min_length=8, max_length=256)

    @field_validator("new_password")
    @classmethod
    def password_fits_bcrypt(cls, value: str) -> str:
        return _validate_bcrypt_password_length(value)
