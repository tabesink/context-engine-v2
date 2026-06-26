from __future__ import annotations

from dataclasses import dataclass, field
from typing import Literal

from app.query.models import ConversationMessage


@dataclass(frozen=True)
class ChatTurn:
    domain_id: str | None
    user_id: str
    client_turn_id: str
    question: str
    turn_kind: Literal["rag", "conversational"] = "rag"
    history: tuple[ConversationMessage, ...] = ()
    document_ids: tuple[str, ...] | None = None


@dataclass(frozen=True)
class Citation:
    reference_id: str | None
    source_path: str | None
    document_id: str | None


@dataclass(frozen=True)
class EvidenceSnippet:
    id: str
    text: str
    document_id: str | None
    score: float | None = None
    metadata: dict[str, object] = field(default_factory=dict)


@dataclass(frozen=True)
class EvidenceSet:
    snippets: tuple[EvidenceSnippet, ...]
    citations: tuple[Citation, ...] = ()
    retrieval_metadata: dict[str, object] = field(default_factory=dict)


@dataclass(frozen=True)
class ContextBudgetMetadata:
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
    max_chars_per_history_message: int
    max_chars_per_evidence_snippet: int

    @property
    def context_truncated(self) -> bool:
        return self.history_dropped > 0 or self.evidence_dropped > 0


@dataclass(frozen=True)
class SynthesisMessage:
    role: Literal["system", "user", "assistant"]
    content: str


@dataclass(frozen=True)
class SynthesisMessagePlan:
    messages: tuple[SynthesisMessage, ...]
    evidence_ids: tuple[str, ...]
    context_budget: ContextBudgetMetadata
    evidence_delimiter: str


@dataclass(frozen=True)
class PreparedChatTurn:
    turn: ChatTurn
    config: "ResolvedSynthesisConfig"
    evidence: EvidenceSet
    citations: tuple[Citation, ...]
    prompt: SynthesisMessagePlan


@dataclass(frozen=True)
class ResolvedSynthesisConfig:
    synthesis_profile_id: str
    source_profile_id: str
    revision_number: int
    provider: str
    model: str
    base_url: str
    credential_version_id: str | None
    api_key: str | None


@dataclass(frozen=True)
class SynthesisStatus:
    state: Literal["completed", "evidence_only"]
    profile_id: str
    source_profile_id: str
    revision_number: int
    credential_version_id: str | None
    generation_attempts: int
    error_code: str | None = None
    error_message: str | None = None
    context_truncated: bool = False
    citation_validation: dict[str, object] = field(default_factory=dict)


@dataclass(frozen=True)
class ChatTurnResult:
    status: Literal["answered", "evidence_only"]
    answer: str | None
    evidence: EvidenceSet
    citations: tuple[Citation, ...]
    synthesis: SynthesisStatus


class ChatSynthesisError(Exception):
    def __init__(self, *, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class SynthesisConfigurationError(ChatSynthesisError):
    pass


class RetrievalError(ChatSynthesisError):
    pass


class GenerationError(ChatSynthesisError):
    def __init__(self, *, code: str, message: str, is_transient: bool):
        super().__init__(code=code, message=message)
        self.is_transient = is_transient
