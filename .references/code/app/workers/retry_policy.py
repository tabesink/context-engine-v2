from dataclasses import dataclass

from app.document_processing.parser_errors import (
    DocumentParserError,
    ReductoAuthError,
    ReductoMalformedResponseError,
    ReductoNetworkError,
    ReductoProviderError,
)
from app.services.lightrag_ingestion_service import DomainIngestBusy


@dataclass(frozen=True)
class RetryClassification:
    code: str
    retryable: bool
    provider_request_id: str | None = None


def classify_operation_failure(exc: Exception) -> RetryClassification:
    provider_request_id = getattr(exc, "provider_request_id", None)
    if provider_request_id is not None:
        provider_request_id = str(provider_request_id)

    if isinstance(exc, DomainIngestBusy):
        return RetryClassification(
            code="domain_ingest_lock_busy",
            retryable=True,
            provider_request_id=provider_request_id,
        )
    if isinstance(exc, TimeoutError):
        return RetryClassification(
            code="provider_timeout",
            retryable=True,
            provider_request_id=provider_request_id,
        )
    if isinstance(exc, ReductoNetworkError):
        return RetryClassification(
            code="parser_network_error",
            retryable=True,
            provider_request_id=provider_request_id,
        )
    if isinstance(exc, ReductoProviderError):
        return RetryClassification(
            code="parser_provider_error",
            retryable=True,
            provider_request_id=provider_request_id,
        )
    if isinstance(exc, ReductoAuthError):
        return RetryClassification(
            code="provider_secret_missing",
            retryable=False,
            provider_request_id=provider_request_id,
        )
    if isinstance(exc, ReductoMalformedResponseError):
        return RetryClassification(
            code="invalid_parser_output",
            retryable=False,
            provider_request_id=provider_request_id,
        )
    if isinstance(exc, DocumentParserError):
        return RetryClassification(
            code=getattr(exc, "code", "parser_error"),
            retryable=False,
            provider_request_id=provider_request_id,
        )

    message = str(exc).lower()
    if "already ingesting" in message or "lock" in message and "busy" in message:
        return RetryClassification(
            code="domain_ingest_lock_busy",
            retryable=True,
            provider_request_id=provider_request_id,
        )
    if "redis" in message or "storage" in message:
        return RetryClassification(
            code="transient_storage_error",
            retryable=True,
            provider_request_id=provider_request_id,
        )
    if "timeout" in message or "timed out" in message:
        return RetryClassification(
            code="provider_timeout",
            retryable=True,
            provider_request_id=provider_request_id,
        )
    if "429" in message or "rate limit" in message:
        return RetryClassification(
            code="provider_rate_limited",
            retryable=True,
            provider_request_id=provider_request_id,
        )
    if " 5" in message or "5xx" in message or "server error" in message:
        return RetryClassification(
            code="provider_server_error",
            retryable=True,
            provider_request_id=provider_request_id,
        )
    if "missing required secret" in message or "missing provider secret" in message:
        return RetryClassification(
            code="provider_secret_missing",
            retryable=False,
            provider_request_id=provider_request_id,
        )
    if "unsupported" in message:
        return RetryClassification(
            code="unsupported_file",
            retryable=False,
            provider_request_id=provider_request_id,
        )
    if "malformed" in message or "no source chunks" in message or "invalid" in message:
        return RetryClassification(
            code="invalid_parser_output",
            retryable=False,
            provider_request_id=provider_request_id,
        )
    return RetryClassification(
        code="operation_failed",
        retryable=False,
        provider_request_id=provider_request_id,
    )
