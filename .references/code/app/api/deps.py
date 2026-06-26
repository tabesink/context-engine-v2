from fastapi import Depends, Request
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.errors import forbidden, unauthorized
from app.core.security import decode_access_token
from app.domain.models import UserRole
from app.storage.db import get_session
from app.storage.repositories.users import UserRepository
from app.storage.tables import UserRow

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/auth/login", auto_error=False)


def get_current_user(
    request: Request,
    token: str | None = Depends(oauth2_scheme),
    session: Session = Depends(get_session),
) -> UserRow:
    session_token = token or request.cookies.get(get_settings().session_cookie_name)
    if not session_token:
        raise unauthorized()
    payload = decode_access_token(session_token)
    user_id = payload.get("sub")
    if not user_id:
        raise unauthorized("Invalid authentication token")
    user = UserRepository(session).get_by_id(user_id)
    if not user or not user.is_active:
        raise unauthorized("User is inactive or missing")
    return user


def require_admin(user: UserRow = Depends(get_current_user)) -> UserRow:
    if user.role != UserRole.ADMIN.value:
        raise forbidden("Admin access required")
    return user

