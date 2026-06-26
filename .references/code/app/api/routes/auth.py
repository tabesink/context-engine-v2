from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.errors import unauthorized
from app.core.security import create_access_token, verify_and_update_password
from app.domain.models import UserRole
from app.schemas.auth import LoginRequest, TokenResponse, UserResponse
from app.storage.db import get_session
from app.storage.repositories.users import UserRepository
from app.storage.tables import UserRow

router = APIRouter(prefix="/auth", tags=["auth"])


def user_response(user: UserRow) -> UserResponse:
    return UserResponse(
        id=user.id,
        username=user.email,
        role=UserRole(user.role),
        is_active=user.is_active,
    )


@router.post("/login")
def login(
    request: LoginRequest,
    response: Response,
    session: Session = Depends(get_session),
) -> TokenResponse:
    user = UserRepository(session).get_by_username(request.username)
    if not user:
        raise unauthorized("Invalid username or password")
    verified, updated_hash = verify_and_update_password(request.password, user.password_hash)
    if not verified:
        raise unauthorized("Invalid username or password")
    if updated_hash:
        user.password_hash = updated_hash
        session.add(user)
        session.commit()
    token = create_access_token(user_id=user.id, username=user.email, role=UserRole(user.role))
    _set_session_cookie(response, token)
    return TokenResponse(access_token=token)


def _set_session_cookie(response: Response, token: str) -> None:
    settings = get_settings()
    env = settings.environment.strip().lower()
    secure = settings.session_cookie_secure
    if secure is None:
        secure = env in {"production", "staging"}
    response.set_cookie(
        key=settings.session_cookie_name,
        value=token,
        max_age=settings.access_token_minutes * 60,
        httponly=True,
        secure=secure,
        samesite="lax",
    )


@router.get("/me")
def me(user: UserRow = Depends(get_current_user)) -> UserResponse:
    return user_response(user)

