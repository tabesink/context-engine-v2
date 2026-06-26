from datetime import UTC, datetime, timedelta
import hashlib
from typing import Any

import bcrypt
from jose import JWTError, jwt
from passlib.context import CryptContext

from app.core.config import get_settings
from app.core.errors import unauthorized
from app.domain.models import UserRole

legacy_pwd_context = CryptContext(schemes=["pbkdf2_sha256"], deprecated="auto")
ALGORITHM = "HS256"
BCRYPT_PREFIX = "{bcrypt}"
BCRYPT_SHA256_PREFIX = "{bcrypt_sha256}"
MAX_BCRYPT_PASSWORD_BYTES = 72


def hash_password(password: str) -> str:
    password_bytes = _bcrypt_password_bytes(password)
    hashed = bcrypt.hashpw(password_bytes, bcrypt.gensalt()).decode("ascii")
    return f"{BCRYPT_PREFIX}{hashed}"


def verify_password(password: str, password_hash: str) -> bool:
    return verify_and_update_password(password, password_hash)[0]


def verify_and_update_password(password: str, password_hash: str) -> tuple[bool, str | None]:
    if password_hash.startswith(BCRYPT_PREFIX):
        stored_hash = password_hash.removeprefix(BCRYPT_PREFIX).encode("ascii")
        try:
            return bcrypt.checkpw(_bcrypt_password_bytes(password), stored_hash), None
        except ValueError:
            return False, None

    if password_hash.startswith(BCRYPT_SHA256_PREFIX):
        stored_hash = password_hash.removeprefix(BCRYPT_SHA256_PREFIX).encode("ascii")
        digest = hashlib.sha256(password.encode("utf-8")).digest()
        try:
            verified = bcrypt.checkpw(digest, stored_hash)
        except ValueError:
            return False, None
        if not verified:
            return False, None
        return True, _updated_hash_for_verified_password(password)

    try:
        verified = legacy_pwd_context.verify(password, password_hash)
    except ValueError:
        return False, None
    if not verified:
        return False, None
    return True, _updated_hash_for_verified_password(password)


def _bcrypt_password_bytes(password: str) -> bytes:
    password_bytes = password.encode("utf-8")
    if len(password_bytes) > MAX_BCRYPT_PASSWORD_BYTES:
        raise ValueError("Password exceeds bcrypt's 72-byte UTF-8 limit")
    return password_bytes


def _updated_hash_for_verified_password(password: str) -> str | None:
    try:
        return hash_password(password)
    except ValueError:
        return None


def create_access_token(*, user_id: str, username: str, role: UserRole) -> str:
    settings = get_settings()
    expires_at = datetime.now(UTC) + timedelta(minutes=settings.access_token_minutes)
    payload: dict[str, Any] = {
        "sub": user_id,
        "username": username,
        "role": role.value,
        "exp": expires_at,
    }
    return jwt.encode(payload, settings.secret_key, algorithm=ALGORITHM)


def decode_access_token(token: str) -> dict[str, Any]:
    settings = get_settings()
    try:
        return jwt.decode(token, settings.secret_key, algorithms=[ALGORITHM])
    except JWTError as exc:
        raise unauthorized("Invalid authentication token") from exc

