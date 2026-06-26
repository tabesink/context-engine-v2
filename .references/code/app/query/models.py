from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


QueryMode = Literal["local", "global", "hybrid", "naive", "mix"]
PromptProfileId = Literal["lightrag-direct-rag-v1"]


class ConversationMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=8000)

    @field_validator("content")
    @classmethod
    def _normalize_content(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("content must not be empty")
        return normalized


class ConversationInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    id: str | None = Field(default=None, min_length=1, max_length=128)
    history: list[ConversationMessage] = Field(default_factory=list)


class QueryControls(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: QueryMode | None = None
    top_k: int | None = Field(default=None, ge=1, le=100)
    chunk_top_k: int | None = Field(default=None, ge=1, le=100)
    max_entity_tokens: int | None = Field(default=None, ge=1, le=65535)
    max_relation_tokens: int | None = Field(default=None, ge=1, le=65535)
    max_total_tokens: int | None = Field(default=None, ge=1, le=65535)
    hl_keywords: list[str] | None = Field(default=None, max_length=20)
    ll_keywords: list[str] | None = Field(default=None, max_length=20)
    enable_rerank: bool | None = None
    response_type: str | None = Field(default=None, min_length=1, max_length=128)
    model_profile_id: str | None = Field(default=None, min_length=1, max_length=128)
    prompt_profile_id: PromptProfileId | None = None
    user_prompt: str | None = Field(default=None, min_length=1, max_length=4000)

    @field_validator("hl_keywords", "ll_keywords")
    @classmethod
    def _normalize_keywords(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        normalized: list[str] = []
        for item in value:
            keyword = item.strip()
            if not keyword:
                continue
            if len(keyword) > 128:
                raise ValueError("keyword values must be <= 128 characters")
            normalized.append(keyword)
        return normalized or None

    @field_validator("response_type", "model_profile_id", "user_prompt")
    @classmethod
    def _normalize_optional_text(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = value.strip()
        if not normalized:
            return None
        return normalized


class ChatQueryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: str = Field(min_length=3, max_length=12000)
    domain: str = Field(min_length=1, max_length=64)
    document_ids: list[str] | None = Field(default=None, max_length=200)
    controls: QueryControls | None = None
    conversation: ConversationInput | None = None

    @field_validator("query")
    @classmethod
    def _normalize_query(cls, value: str) -> str:
        normalized = value.strip()
        if len(normalized) < 3:
            raise ValueError("query must be at least 3 characters")
        return normalized

    @field_validator("domain")
    @classmethod
    def _normalize_domain(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("domain is required")
        return normalized

    @field_validator("document_ids")
    @classmethod
    def _normalize_document_ids(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        normalized = [item.strip() for item in value if item and item.strip()]
        return normalized or None


class AuthorizedQueryScope(BaseModel):
    domain: str
    document_ids: list[str] | None = None


class EffectiveRetrievalControls(BaseModel):
    mode: QueryMode | None = None
    top_k: int | None = None
    chunk_top_k: int | None = None
    max_entity_tokens: int | None = None
    max_relation_tokens: int | None = None
    max_total_tokens: int | None = None
    hl_keywords: list[str] | None = None
    ll_keywords: list[str] | None = None
    enable_rerank: bool | None = None


class EffectiveQueryPlan(BaseModel):
    scope: AuthorizedQueryScope
    retrieval: EffectiveRetrievalControls
    answer_model_profile_id: str
    prompt_profile_id: PromptProfileId
    response_type: str | None = None
    user_prompt: str | None = None
    history: list[ConversationMessage] = Field(default_factory=list)

