from dataclasses import dataclass

from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.query.models import (
    AuthorizedQueryScope,
    ChatQueryRequest,
    ConversationMessage,
    EffectiveQueryPlan,
    EffectiveRetrievalControls,
)
from app.services.lightrag_domain_registry import LightRAGDomainRegistry
from app.services.ai_model_settings_service import AIModelSettingsService
from app.services.model_profile_resolver import ModelProfileResolver
from app.storage.repositories.ai_model_settings import AIModelSettingsRepository

_PROMPT_PROFILE_ALLOWLIST = {"lightrag-direct-rag-v1"}
_DEFAULT_PROMPT_PROFILE = "lightrag-direct-rag-v1"
_MAX_HISTORY_TURNS = 8
_MAX_HISTORY_TOTAL_CHARS = 32000
_MAX_TOP_K = 80
_MAX_CHUNK_TOP_K = 60
_MAX_ENTITY_TOKENS = 12000
_MAX_RELATION_TOKENS = 12000
_MAX_TOTAL_TOKENS = 32000


@dataclass(frozen=True)
class DomainQueryCapabilities:
    rerank_supported: bool = False


class QueryPolicy:
    def __init__(self, session: Session):
        service = AIModelSettingsService(AIModelSettingsRepository(session))
        self.model_profile_resolver = ModelProfileResolver(service)
        self.domain_registry = LightRAGDomainRegistry()

    def build_effective_plan(
        self,
        *,
        request: ChatQueryRequest,
        scope: AuthorizedQueryScope,
    ) -> EffectiveQueryPlan:
        controls = request.controls
        prompt_profile_id = controls.prompt_profile_id if controls else None
        if prompt_profile_id is None:
            prompt_profile_id = _DEFAULT_PROMPT_PROFILE
        if prompt_profile_id not in _PROMPT_PROFILE_ALLOWLIST:
            raise HTTPException(status_code=400, detail="prompt_profile_id is not allowed")

        requested_profile_id = controls.model_profile_id if controls else None
        try:
            llm_profile = self.model_profile_resolver.resolve_llm_profile(requested_profile_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

        capabilities = self._domain_capabilities(scope.domain)
        self._validate_control_caps(request=request, capabilities=capabilities)

        retrieval = EffectiveRetrievalControls(
            mode=controls.mode if controls else None,
            top_k=controls.top_k if controls else None,
            chunk_top_k=controls.chunk_top_k if controls else None,
            max_entity_tokens=controls.max_entity_tokens if controls else None,
            max_relation_tokens=controls.max_relation_tokens if controls else None,
            max_total_tokens=controls.max_total_tokens if controls else None,
            hl_keywords=controls.hl_keywords if controls else None,
            ll_keywords=controls.ll_keywords if controls else None,
            enable_rerank=controls.enable_rerank if controls else None,
        )

        response_type = controls.response_type if controls else None
        user_prompt = controls.user_prompt if controls else None
        history = self._sanitize_history(request)

        return EffectiveQueryPlan(
            scope=scope,
            retrieval=retrieval,
            answer_model_profile_id=llm_profile.id,
            prompt_profile_id=prompt_profile_id,
            response_type=response_type,
            user_prompt=user_prompt,
            history=history,
        )

    def _sanitize_history(self, request: ChatQueryRequest) -> list[ConversationMessage]:
        if request.conversation is None:
            return []
        bounded = self._last_user_turns(request.conversation.history)
        total_chars = 0
        retained: list[ConversationMessage] = []
        for message in reversed(bounded):
            next_total = total_chars + len(message.content)
            if next_total > _MAX_HISTORY_TOTAL_CHARS:
                continue
            retained.append(message)
            total_chars = next_total
        retained.reverse()
        return retained

    def _last_user_turns(self, history: list[ConversationMessage]) -> list[ConversationMessage]:
        user_count = sum(1 for message in history if message.role == "user")
        users_to_skip = max(0, user_count - _MAX_HISTORY_TURNS)
        users_seen = 0
        retained: list[ConversationMessage] = []
        for message in history:
            if message.role == "user":
                users_seen += 1
                if users_seen <= users_to_skip:
                    continue
            if users_seen <= users_to_skip:
                continue
            retained.append(message)
        return retained

    def _domain_capabilities(self, domain_id: str) -> DomainQueryCapabilities:
        return DomainQueryCapabilities(rerank_supported=self.domain_registry.supports_rerank(domain_id))

    def _validate_control_caps(
        self,
        *,
        request: ChatQueryRequest,
        capabilities: DomainQueryCapabilities,
    ) -> None:
        controls = request.controls
        if controls is None:
            return
        if controls.top_k is not None and controls.top_k > _MAX_TOP_K:
            raise HTTPException(status_code=400, detail="top_k exceeds this domain's limit")
        if controls.chunk_top_k is not None and controls.chunk_top_k > _MAX_CHUNK_TOP_K:
            raise HTTPException(status_code=400, detail="chunk_top_k exceeds this domain's limit")
        if controls.max_entity_tokens is not None and controls.max_entity_tokens > _MAX_ENTITY_TOKENS:
            raise HTTPException(status_code=400, detail="max_entity_tokens exceeds this domain's limit")
        if controls.max_relation_tokens is not None and controls.max_relation_tokens > _MAX_RELATION_TOKENS:
            raise HTTPException(status_code=400, detail="max_relation_tokens exceeds this domain's limit")
        if controls.max_total_tokens is not None and controls.max_total_tokens > _MAX_TOTAL_TOKENS:
            raise HTTPException(status_code=400, detail="max_total_tokens exceeds this domain's limit")
        if controls.enable_rerank is True and not capabilities.rerank_supported:
            raise HTTPException(status_code=400, detail="reranking is not configured for this domain")
