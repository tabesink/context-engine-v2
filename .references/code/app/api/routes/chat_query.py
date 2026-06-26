import json
import logging
from time import perf_counter
from uuid import NAMESPACE_URL, UUID, uuid5

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.chat_synthesis import ChatSynthesis
from app.chat_synthesis.adapters import LightRAGEvidenceRetriever, OpenAICompatibleTextGeneration
from app.chat_synthesis.models import ChatTurn, RetrievalError, SynthesisConfigurationError
from app.chat_synthesis.profile_resolver import ActiveSynthesisProfileResolver
from app.core.config import get_settings
from app.core.logging import new_correlation_id, structured_log
from app.domain.models import Evidence, PageRef
from app.query.answer_provider import OpenAICompatibleAnswerProvider
from app.query.lightrag_domain_client import LightRAGDomainQueryClient
from app.query.scope import QueryScopeResolver
from app.schemas.chat import (
    CHAT_SCHEMA_VERSION,
    ChatCapabilityResponse,
    ChatContextBudgetPayload,
    ChatTurnStreamRequest,
)
from app.services.retrieval_asset_resolver import RetrievalAssetResolver
from app.services.secret_crypto import SecretCryptoService
from app.storage.db import get_session
from app.storage.repositories.ai_model_settings import AIModelSettingsRepository
from app.storage.repositories.ai_provider_secrets import AIProviderSecretRepository
from app.storage.repositories.document_processing import DocumentProcessingRepository
from app.storage.tables import UserRow

router = APIRouter(tags=["chat-query"])
logger = logging.getLogger(__name__)


@router.get("/chat/capability", response_model=ChatCapabilityResponse)
def get_chat_capability(
    _user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ChatCapabilityResponse:
    synthesis_available = AIModelSettingsRepository(session).get_active_synthesis_profile() is not None
    return ChatCapabilityResponse(
        state="ready" if synthesis_available else "setup_required",
        synthesis_available=synthesis_available,
    )


@router.post("/chat/turn/stream")
async def stream_chat_turn(
    payload: ChatTurnStreamRequest,
    http_request: Request,
    user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> StreamingResponse:
    turn_id = new_correlation_id("turn")
    is_conversational = _is_conversational_turn(payload.question)
    scope = None
    if not is_conversational:
        if payload.domain_id is None:
            raise HTTPException(
                status_code=400,
                detail={
                    "code": "CHAT_DOMAIN_REQUIRED",
                    "message": "Select a LightRAG Domain before asking knowledge-base questions.",
                },
            )
        try:
            scope = QueryScopeResolver(session).resolve(
                domain_id=payload.domain_id,
                requested_document_ids=None,
                user=user,
            )
        except HTTPException as exc:
            structured_log(
                logger,
                logging.WARNING,
                "chat_synthesis.domain_failure",
                request_id=getattr(http_request.state, "request_id", None),
                turn_id=turn_id,
                client_turn_id=payload.client_turn_id,
                user_id=str(user.id),
                domain_id=payload.domain_id,
                error_code=f"domain_scope_http_{exc.status_code}",
            )
            raise
    idempotency_key = _chat_turn_idempotency_key(
        user_id=str(user.id),
        domain_id=scope.domain if scope is not None else "conversation",
        client_turn_id=payload.client_turn_id,
    )
    if not _claim_chat_turn(http_request, idempotency_key):
        raise HTTPException(
            status_code=409,
            detail={
                "code": "CHAT_TURN_DUPLICATE",
                "message": "This chat turn is already being processed.",
            },
        )

    runtime = _build_chat_synthesis_runtime(session, request=http_request)
    turn = ChatTurn(
        domain_id=scope.domain if scope is not None else None,
        user_id=str(user.id),
        client_turn_id=payload.client_turn_id,
        question=payload.question,
        turn_kind="conversational" if is_conversational else "rag",
        history=tuple(payload.conversation.history if payload.conversation else []),
        document_ids=tuple(scope.document_ids) if scope is not None and scope.document_ids else None,
    )
    stream = _stream_chat_turn(
        runtime=runtime,
        turn=turn,
        turn_id=turn_id,
        scope=scope,
        session=session,
        abort_check=http_request.is_disconnected,
    )

    try:
        first_event = await anext(stream)
    except SynthesisConfigurationError as exc:
        _release_chat_turn(http_request, idempotency_key)
        await _close_chat_synthesis(runtime)
        log_event = (
            "chat_synthesis.configuration_unavailable"
            if exc.code == "synthesis_configuration_unavailable"
            else "chat_synthesis.configuration_failed"
        )
        structured_log(
            logger,
            logging.WARNING,
            log_event,
            request_id=getattr(http_request.state, "request_id", None),
            turn_id=turn_id,
            client_turn_id=payload.client_turn_id,
            user_id=str(user.id),
            domain_id=scope.domain,
            error_code=exc.code,
        )
        if exc.code == "synthesis_configuration_unavailable":
            raise HTTPException(
                status_code=409,
                detail={
                    "code": "SYNTHESIS_CONFIGURATION_UNAVAILABLE",
                    "message": "Chat is not configured yet.",
                },
            ) from exc
        raise HTTPException(status_code=503, detail="Chat synthesis is unavailable.") from exc
    except RetrievalError as exc:
        _release_chat_turn(http_request, idempotency_key)
        await _close_chat_synthesis(runtime)
        structured_log(
            logger,
            logging.WARNING,
            "chat_synthesis.retrieval_failed",
            request_id=getattr(http_request.state, "request_id", None),
            turn_id=turn_id,
            client_turn_id=payload.client_turn_id,
            user_id=str(user.id),
            domain_id=scope.domain,
            error_code=exc.code,
        )
        status_code = _retrieval_status_code(exc.code)
        raise HTTPException(status_code=status_code, detail=exc.message) from exc
    except StopAsyncIteration as exc:
        _release_chat_turn(http_request, idempotency_key)
        await _close_chat_synthesis(runtime)
        raise HTTPException(status_code=499, detail="Client disconnected before chat stream started.") from exc

    async def _stream_events():
        try:
            yield first_event
            async for event in stream:
                yield event
        finally:
            _release_chat_turn(http_request, idempotency_key)
            await _close_chat_synthesis(runtime)

    return StreamingResponse(
        _stream_events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "Connection": "keep-alive"},
    )


async def _close_executor(executor: object) -> None:
    if executor is None:
        return
    close = getattr(executor, "aclose", None)
    if close is not None:
        await close()


async def _close_chat_synthesis(runtime: ChatSynthesis) -> None:
    await _close_executor(runtime)
    await _close_executor(getattr(getattr(runtime, "evidence_retriever", None), "client", None))
    await _close_executor(getattr(getattr(runtime, "text_generation", None), "provider", None))


def _build_chat_synthesis_runtime(session: Session, *, request: Request | None = None) -> ChatSynthesis:
    crypto = SecretCryptoService.from_settings(get_settings())
    settings_repository = AIModelSettingsRepository(session)
    secret_repository = AIProviderSecretRepository(session, crypto)
    shared_client = getattr(request.app.state, "http_client", None) if request is not None else None
    evidence_retriever = LightRAGEvidenceRetriever(
        client=LightRAGDomainQueryClient(client=shared_client) if shared_client is not None else None
    )
    text_generation = OpenAICompatibleTextGeneration(
        provider=OpenAICompatibleAnswerProvider(client=shared_client) if shared_client is not None else None
    )
    return ChatSynthesis(
        profile_resolver=ActiveSynthesisProfileResolver(
            settings_repository=settings_repository,
            secret_repository=secret_repository,
        ),
        evidence_retriever=evidence_retriever,
        text_generation=text_generation,
    )


async def _stream_chat_turn(
    *,
    runtime: ChatSynthesis,
    turn: ChatTurn,
    turn_id: str,
    scope,
    session: Session,
    abort_check,
):
    started = perf_counter()
    prepared = await runtime.prepare_turn(turn)
    if prepared.turn.turn_kind != "conversational":
        assert scope is not None
        evidence_payload = [_evidence_payload(snippet) for snippet in prepared.evidence.snippets]
        assets_payload = _assets_payload(
            session=session,
            snippets=prepared.evidence.snippets,
            query=turn.question,
        )
        citations_payload = [
            {
                "reference_id": citation.reference_id,
                "source_path": citation.source_path,
                "document_id": citation.document_id,
            }
            for citation in prepared.citations
        ]
        yield _sse_event(
            "sources",
            {
                "schema_version": CHAT_SCHEMA_VERSION,
                "turn_id": turn_id,
                "scope": {
                    "domain": scope.domain,
                    "document_ids": scope.document_ids,
                },
                "evidence": evidence_payload,
                "assets": assets_payload,
                "citations": citations_payload,
                "context_budget": _context_budget_payload(prepared.prompt.context_budget),
            },
        )
        if await abort_check():
            return
    result = await runtime.generate_answer(prepared)
    total_duration_ms = int((perf_counter() - started) * 1000)
    if result.status == "answered":
        structured_log(
            logger,
            logging.INFO,
            "chat_synthesis.answered",
            turn_id=turn_id,
            client_turn_id=turn.client_turn_id,
            user_id=turn.user_id,
            domain_id=turn.domain_id,
            synthesis_profile_id=result.synthesis.profile_id,
            source_profile_id=result.synthesis.source_profile_id,
            revision_number=result.synthesis.revision_number,
            generation_attempts=result.synthesis.generation_attempts,
            retrieval_ms=_metadata_duration_ms(result.evidence.retrieval_metadata, "retrieval_ms"),
            generation_ms=_metadata_duration_ms(result.evidence.retrieval_metadata, "generation_ms"),
            total_duration_ms=total_duration_ms,
            evidence_count=len(result.evidence.snippets),
            context_truncated=result.synthesis.context_truncated,
            citation_validation=result.synthesis.citation_validation,
        )
        yield _sse_event(
            "answer_complete",
            {
                "schema_version": CHAT_SCHEMA_VERSION,
                "turn_id": turn_id,
                "status": "answered",
                "answer": result.answer or "",
                "synthesis": {
                    "state": result.synthesis.state,
                    "generation_attempts": result.synthesis.generation_attempts,
                    "context_truncated": result.synthesis.context_truncated,
                    "citation_validation": result.synthesis.citation_validation,
                },
            },
        )
        return
    structured_log(
        logger,
        logging.INFO,
        "chat_synthesis.evidence_only",
        turn_id=turn_id,
        client_turn_id=turn.client_turn_id,
        user_id=turn.user_id,
        domain_id=turn.domain_id,
        synthesis_profile_id=result.synthesis.profile_id,
        source_profile_id=result.synthesis.source_profile_id,
        revision_number=result.synthesis.revision_number,
        generation_attempts=result.synthesis.generation_attempts,
        retrieval_ms=_metadata_duration_ms(result.evidence.retrieval_metadata, "retrieval_ms"),
        generation_ms=_metadata_duration_ms(result.evidence.retrieval_metadata, "generation_ms"),
        total_duration_ms=total_duration_ms,
        evidence_count=len(result.evidence.snippets),
        error_code=result.synthesis.error_code,
    )
    yield _sse_event(
        "evidence_only",
        {
            "schema_version": CHAT_SCHEMA_VERSION,
            "turn_id": turn_id,
            "status": "evidence_only",
            "synthesis": {
                "state": result.synthesis.state,
                "generation_attempts": result.synthesis.generation_attempts,
                "error_code": result.synthesis.error_code,
                "context_truncated": result.synthesis.context_truncated,
            },
        },
    )


def _retrieval_status_code(code: str) -> int:
    mapping = {
        "retrieval_timeout": 504,
        "retrieval_unavailable": 503,
        "retrieval_upstream_error": 502,
        "retrieval_invalid_response": 502,
    }
    return mapping.get(code, 502)


def _is_conversational_turn(question: str) -> bool:
    normalized = " ".join(question.lower().strip().split()).strip("!.? ")
    return normalized in {
        "hello",
        "hello there",
        "hey",
        "hi",
        "thanks",
        "thank you",
        "what can you do",
    }


def _evidence_payload(snippet) -> dict[str, object]:
    metadata = snippet.metadata or {}
    chunk_id = metadata.get("chunk_id")
    reference_id = metadata.get("reference_id")
    source_path = metadata.get("source_path")
    document_id = snippet.document_id or str(uuid5(NAMESPACE_URL, f"unknown:{snippet.id}"))
    workspace_node_id = metadata.get("workspace_node_id")
    if not isinstance(workspace_node_id, str) or not workspace_node_id:
        workspace_node_id = f"chunk:{document_id}:{chunk_id}" if chunk_id else f"document:{document_id}"
    source = (
        {
            "kind": "chunk",
            "document_id": document_id,
            "chunk_id": str(chunk_id),
            "workspace_node_id": workspace_node_id,
        }
        if chunk_id
        else {
            "kind": "document",
            "document_id": document_id,
            "workspace_node_id": workspace_node_id,
        }
    )
    return {
        "evidence_id": snippet.id,
        "source": source,
        "document_id": document_id,
        "source_engine": "lightrag",
        "text": snippet.text,
        "score": snippet.score,
        "page_start": None,
        "page_end": None,
        "section_title": None,
        "source_path": source_path,
        "document_title": metadata.get("document_title"),
        "chunk_id": str(chunk_id) if chunk_id else None,
        "reference_id": str(reference_id) if reference_id else None,
        "workspace_node_id": workspace_node_id,
        "metadata": metadata,
    }


def _assets_payload(*, session: Session, snippets, query: str) -> list[dict[str, object]]:
    evidence = [_snippet_to_evidence(snippet) for snippet in snippets]
    assets = RetrievalAssetResolver(DocumentProcessingRepository(session)).resolve(
        evidence,
        query=query,
        include_thumbnails=True,
        max_assets=5,
    )
    return [asset.model_dump() for asset in assets]


def _snippet_to_evidence(snippet) -> Evidence:
    metadata = snippet.metadata or {}
    document_id = _document_uuid(snippet.document_id, fallback_key=snippet.id)
    page_start = _int_or_none(metadata.get("page_start"))
    page_end = _int_or_none(metadata.get("page_end"))
    return Evidence(
        id=snippet.id,
        document_id=document_id,
        source_engine="lightrag",
        text=snippet.text,
        score=_float_or_none(snippet.score),
        page_ref=PageRef(document_id=document_id, page_start=page_start, page_end=page_end),
        metadata=metadata,
    )


def _document_uuid(value: object, *, fallback_key: str) -> UUID:
    if value is None:
        return uuid5(NAMESPACE_URL, f"unknown:{fallback_key}")
    try:
        return UUID(str(value))
    except ValueError:
        return uuid5(NAMESPACE_URL, str(value))


def _int_or_none(value: object) -> int | None:
    if isinstance(value, int):
        return value
    if isinstance(value, str) and value.isdigit():
        return int(value)
    return None


def _float_or_none(value: object) -> float | None:
    if isinstance(value, int | float):
        return float(value)
    return None


def _context_budget_payload(metadata) -> dict[str, object]:
    return ChatContextBudgetPayload(
        context_truncated=metadata.context_truncated,
        history_retained=metadata.history_retained,
        history_dropped=metadata.history_dropped,
        evidence_retained=metadata.evidence_retained,
        evidence_dropped=metadata.evidence_dropped,
        history_chars=metadata.history_chars,
        evidence_chars=metadata.evidence_chars,
        max_history_messages=metadata.max_history_messages,
        max_history_chars=metadata.max_history_chars,
        max_evidence_snippets=metadata.max_evidence_snippets,
        max_evidence_chars=metadata.max_evidence_chars,
    ).model_dump()


def _chat_turn_idempotency_key(*, user_id: str, domain_id: str, client_turn_id: str) -> str:
    return f"chat-turn:{user_id}:{domain_id}:{client_turn_id}"


def _claim_chat_turn(request: Request, key: str, *, ttl_seconds: int = 300) -> bool:
    redis_client = getattr(request.app.state, "redis_client", None)
    if redis_client is not None:
        try:
            return bool(redis_client.set(key, "in_progress", nx=True, ex=ttl_seconds))
        except Exception:
            structured_log(
                logger,
                logging.WARNING,
                "chat_synthesis.idempotency_unavailable",
                request_id=getattr(request.state, "request_id", None),
            )
    locks: set[str] = getattr(request.app.state, "chat_turn_locks", set())
    request.app.state.chat_turn_locks = locks
    if key in locks:
        return False
    locks.add(key)
    return True


def _release_chat_turn(request: Request, key: str) -> None:
    redis_client = getattr(request.app.state, "redis_client", None)
    if redis_client is not None:
        try:
            redis_client.delete(key)
            return
        except Exception:
            structured_log(
                logger,
                logging.WARNING,
                "chat_synthesis.idempotency_release_failed",
                request_id=getattr(request.state, "request_id", None),
            )
    locks: set[str] = getattr(request.app.state, "chat_turn_locks", set())
    locks.discard(key)


def _sse_event(event: str, payload: dict[str, object]) -> str:
    return f"event: {event}\ndata: {json.dumps(payload, separators=(',', ':'))}\n\n"


def _metadata_duration_ms(metadata: dict[str, object], key: str) -> int | None:
    value = metadata.get(key)
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return int(value)
    return None

