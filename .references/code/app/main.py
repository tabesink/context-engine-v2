from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
import logging
import time

import httpx
from redis import Redis
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.requests import Request
from starlette.types import Message, Receive

from app.api.routes import (
    admin,
    ai_settings,
    auth,
    chat_query,
    document_parser_settings,
    documents,
    health,
    lightrag,
    lightrag_admin,
    operations,
    retrieve,
    users,
    workspace_context,
)
from app.core.config import get_settings
from app.core.logging import (
    configure_logging,
    new_correlation_id,
    reset_request_id,
    set_request_id,
    structured_log,
)


logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    configure_logging()
    settings = get_settings()
    timeout = httpx.Timeout(
        connect=10.0,
        read=max(10.0, settings.lightrag_timeout_seconds),
        write=10.0,
        pool=10.0,
    )
    limits = httpx.Limits(max_connections=100, max_keepalive_connections=20)
    async with httpx.AsyncClient(timeout=timeout, limits=limits) as http_client:
        app.state.http_client = http_client
        app.state.redis_client = Redis.from_url(settings.redis_url)
        app.state.chat_turn_locks = set()
        try:
            yield
        finally:
            app.state.redis_client.close()


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title=settings.app_name, lifespan=lifespan)
    app.state.rate_limit_buckets = {}

    @app.middleware("http")
    async def request_correlation_middleware(request: Request, call_next):
        request_id = _safe_request_id(request.headers.get("X-Request-ID"))
        token = set_request_id(request_id)
        request.state.request_id = request_id
        try:
            guard_response = _request_guard_response(app, request, request_id)
            if guard_response is not None:
                return guard_response
            _wrap_request_receive_with_size_limit(request)
            response = await call_next(request)
            if getattr(request.state, "body_too_large", False):
                return _request_body_too_large_response(request_id)
            response.headers["X-Request-ID"] = request_id
            return response
        except _RequestBodyTooLarge:
            return _request_body_too_large_response(request_id)
        except Exception:
            structured_log(
                logger,
                logging.ERROR,
                "api.request_failed",
                request_id=request_id,
                method=request.method,
                path=request.url.path,
            )
            return JSONResponse(
                status_code=500,
                content={"detail": "Internal Server Error", "request_id": request_id},
                headers={"X-Request-ID": request_id},
            )
        finally:
            reset_request_id(token)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.allowed_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(documents.router)
    app.include_router(documents.domain_router)
    app.include_router(admin.router)
    app.include_router(ai_settings.router)
    app.include_router(document_parser_settings.router)
    app.include_router(retrieve.router)
    app.include_router(chat_query.router)
    app.include_router(lightrag.router)
    app.include_router(lightrag_admin.router)
    app.include_router(lightrag_admin.admin_router)
    app.include_router(users.router)
    app.include_router(workspace_context.router)
    app.include_router(operations.router)
    return app


def _safe_request_id(value: str | None) -> str:
    candidate = (value or "").strip()
    if candidate and len(candidate) <= 128 and all(char.isprintable() for char in candidate):
        return candidate
    return new_correlation_id("req")


def _request_guard_response(
    app: FastAPI,
    request: Request,
    request_id: str,
) -> JSONResponse | None:
    size_response = _oversized_request_response(request, request_id)
    if size_response is not None:
        return size_response
    return _rate_limit_response(app, request, request_id)


def _oversized_request_response(request: Request, request_id: str) -> JSONResponse | None:
    content_length = request.headers.get("content-length")
    if not content_length:
        return None
    try:
        request_size = int(content_length)
    except ValueError:
        return None
    if request_size <= get_settings().max_request_body_bytes:
        return None
    return _request_body_too_large_response(request_id)


class _RequestBodyTooLarge(Exception):
    pass


def _wrap_request_receive_with_size_limit(request: Request) -> None:
    max_body_bytes = get_settings().max_request_body_bytes
    received_bytes = 0
    original_receive: Receive = request._receive

    async def limited_receive() -> Message:
        nonlocal received_bytes
        if getattr(request.state, "body_too_large", False):
            return {"type": "http.request", "body": b"", "more_body": False}
        message = await original_receive()
        if message["type"] == "http.request":
            body = message.get("body", b"")
            received_bytes += len(body)
            if received_bytes > max_body_bytes:
                request.state.body_too_large = True
                return {"type": "http.request", "body": b"", "more_body": False}
        return message

    request._receive = limited_receive


def _request_body_too_large_response(request_id: str) -> JSONResponse:
    return JSONResponse(
        status_code=413,
        content={"detail": "Request body too large", "request_id": request_id},
        headers={"X-Request-ID": request_id},
    )


def _rate_limit_response(app: FastAPI, request: Request, request_id: str) -> JSONResponse | None:
    settings = get_settings()
    if settings.rate_limit_requests == 0 or not _rate_limited_path(request):
        return None

    now = time.monotonic()
    window_seconds = settings.rate_limit_window_seconds
    client_host = request.client.host if request.client else "unknown"
    key = f"{client_host}:{request.method}:{request.url.path}"
    buckets: dict[str, list[float]] = app.state.rate_limit_buckets
    recent = [
        timestamp
        for timestamp in buckets.get(key, [])
        if now - timestamp < window_seconds
    ]
    if len(recent) >= settings.rate_limit_requests:
        buckets[key] = recent
        return JSONResponse(
            status_code=429,
            content={"detail": "Too many requests", "request_id": request_id},
            headers={
                "X-Request-ID": request_id,
                "Retry-After": str(window_seconds),
            },
        )
    recent.append(now)
    buckets[key] = recent
    return None


def _rate_limited_path(request: Request) -> bool:
    if request.method not in {"POST", "PUT", "PATCH", "DELETE"}:
        return False
    return request.url.path in {
        "/auth/login",
        "/retrieve",
        "/chat/turn/stream",
        "/admin/documents/upload",
    }


app = create_app()

