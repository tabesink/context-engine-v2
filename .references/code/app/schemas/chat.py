from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.query.models import ConversationMessage

CHAT_SCHEMA_VERSION = "2026-06-24"


class ChatTurnConversationInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    history: list[ConversationMessage] = Field(default_factory=list)


class ChatTurnStreamRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    domain_id: str | None = Field(default=None, min_length=1, max_length=64)
    client_turn_id: str = Field(min_length=1, max_length=128)
    question: str = Field(min_length=1, max_length=12000)
    conversation: ChatTurnConversationInput | None = None

    @field_validator("domain_id", "client_turn_id", "question")
    @classmethod
    def _normalize_required_text(cls, value: str) -> str:
        normalized = value.strip()
        if not normalized:
            raise ValueError("field must not be empty")
        return normalized


class ChatCapabilityResponse(BaseModel):
    schema_version: str = CHAT_SCHEMA_VERSION
    state: Literal["ready", "setup_required", "configuration_invalid"]
    synthesis_available: bool


class ChatContextBudgetPayload(BaseModel):
    context_truncated: bool
    history_retained: int
    history_dropped: int
    evidence_retained: int
    evidence_dropped: int
    history_chars: int
    evidence_chars: int
    max_history_messages: int
    max_history_chars: int
    max_evidence_snippets: int
    max_evidence_chars: int

