from __future__ import annotations

import json
import logging
import re
from contextvars import ContextVar
from logging.handlers import RotatingFileHandler
from pathlib import Path
from typing import Any
from uuid import uuid4

from app.core.config import Settings, get_settings


_request_id: ContextVar[str | None] = ContextVar("request_id", default=None)
_SENSITIVE_KEY_PARTS = ("api_key", "authorization", "token", "password", "secret", "database_url")
_MAX_REDACTED_STRING_LENGTH = 100_000
LOG_FILE_MAX_BYTES = 2 * 1024 * 1024
LOG_FILE_BACKUP_COUNT = 5
_REDACTION_PATTERNS = (
    re.compile(r"(?i)\b(authorization\s*:\s*bearer\s+)([^\s,;]+)"),
    re.compile(r"(?i)\b(bearer\s+)([^\s,;\"']+)"),
    re.compile(r"(?i)\b(api[-_ ]?key\s*[=:]\s*)([^\s,;]+)"),
    re.compile(r"(?i)\b(token\s*[=:]\s*)([^\s,;]+)"),
    re.compile(r"(?i)\b(password\s*[=:]\s*)([^\s,;]+)"),
    re.compile(r"(?i)\b(secret\s*[=:]\s*)([^\s,;]+)"),
    re.compile(r"(?i)\b(postgres(?:ql)?://)([^@\s]+)@"),
)
_STANDARD_LOG_RECORD_ATTRS = {
    "args",
    "asctime",
    "created",
    "exc_info",
    "exc_text",
    "filename",
    "funcName",
    "levelname",
    "levelno",
    "lineno",
    "module",
    "msecs",
    "message",
    "msg",
    "name",
    "pathname",
    "process",
    "processName",
    "relativeCreated",
    "stack_info",
    "thread",
    "threadName",
}


def current_request_id() -> str | None:
    return _request_id.get()


def set_request_id(request_id: str | None):
    return _request_id.set(request_id)


def reset_request_id(token) -> None:
    _request_id.reset(token)


def new_correlation_id(prefix: str) -> str:
    return f"{prefix}-{uuid4().hex}"


def structured_log(
    logger: logging.Logger,
    level: int,
    event: str,
    **fields: object,
) -> None:
    extra = {
        "event": event,
        "request_id": fields.pop("request_id", None) or current_request_id(),
    }
    extra.update({key: value for key, value in fields.items() if value is not None})
    logger.log(level, event, extra=extra)


def redact_text(value: str) -> str:
    text = value[:_MAX_REDACTED_STRING_LENGTH]
    redacted = text
    for pattern in _REDACTION_PATTERNS:
        redacted = pattern.sub(r"\1[redacted]", redacted)
    return redacted


def redact_value(value: Any) -> Any:
    if isinstance(value, str):
        return redact_text(value)
    if isinstance(value, dict):
        redacted: dict[str, Any] = {}
        for key, item in value.items():
            lowered = key.lower()
            if any(part in lowered for part in _SENSITIVE_KEY_PARTS):
                redacted[key] = "[redacted]"
            else:
                redacted[key] = redact_value(item)
        return redacted
    if isinstance(value, list):
        return [redact_value(item) for item in value]
    if isinstance(value, tuple):
        return [redact_value(item) for item in value]
    return value


def configure_logging(settings: Settings | None = None) -> None:
    resolved = settings or get_settings()
    root = logging.getLogger()
    root.setLevel(logging.INFO)
    if root.handlers:
        return
    text_formatter = logging.Formatter("%(asctime)s %(levelname)s %(name)s %(message)s")
    stdout_handler = logging.StreamHandler()
    stdout_handler.setFormatter(text_formatter)
    root.addHandler(stdout_handler)
    file_handler = _build_file_handler(resolved.app_log_path)
    root.addHandler(file_handler)


def _build_file_handler(path: Path) -> RotatingFileHandler:
    path.parent.mkdir(parents=True, exist_ok=True)
    handler = RotatingFileHandler(
        filename=path,
        maxBytes=LOG_FILE_MAX_BYTES,
        backupCount=LOG_FILE_BACKUP_COUNT,
        encoding="utf-8",
    )
    handler.setFormatter(_JsonLineFormatter())
    return handler


class _JsonLineFormatter(logging.Formatter):
    def format(self, record: logging.LogRecord) -> str:
        payload = {
            "timestamp": self.formatTime(record, self.datefmt),
            "level": record.levelname,
            "logger": record.name,
            "event": redact_text(str(getattr(record, "event", record.getMessage()))),
        }
        request_id = getattr(record, "request_id", None)
        if request_id:
            payload["request_id"] = request_id
        for key, value in record.__dict__.items():
            if key in _STANDARD_LOG_RECORD_ATTRS or key in {"event", "request_id"}:
                continue
            payload[key] = redact_value(value)
        return json.dumps(payload, separators=(",", ":"), ensure_ascii=True)

