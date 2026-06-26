from __future__ import annotations

import re
from typing import Any, Protocol

from app.chat_synthesis.models import (
    ChatTurn,
    ChatTurnResult,
    EvidenceSet,
    GenerationError,
    PreparedChatTurn,
    ResolvedSynthesisConfig,
    SynthesisStatus,
    SynthesisMessagePlan,
)
from app.chat_synthesis.prompt_assembly import PromptAssembly


class _EvidenceRetriever(Protocol):
    async def retrieve(self, *, turn: ChatTurn) -> EvidenceSet: ...


class _TextGeneration(Protocol):
    async def generate(
        self,
        *,
        turn: ChatTurn,
        config: ResolvedSynthesisConfig,
        prompt: SynthesisMessagePlan,
    ) -> str: ...


class ChatSynthesis:
    def __init__(
        self,
        *,
        profile_resolver: Any,
        evidence_retriever: _EvidenceRetriever,
        text_generation: _TextGeneration,
        prompt_assembly: PromptAssembly | None = None,
        max_generation_attempts: int = 2,
    ) -> None:
        self.profile_resolver = profile_resolver
        self.evidence_retriever = evidence_retriever
        self.text_generation = text_generation
        self.prompt_assembly = prompt_assembly or PromptAssembly()
        self.max_generation_attempts = max(1, max_generation_attempts)

    async def answer(self, turn: ChatTurn) -> ChatTurnResult:
        prepared = await self.prepare_turn(turn)
        return await self.generate_answer(prepared)

    async def prepare_turn(self, turn: ChatTurn) -> PreparedChatTurn:
        resolved = self.profile_resolver.resolve_active_profile()
        if turn.turn_kind == "conversational":
            evidence = EvidenceSet(snippets=())
            prompt = self.prompt_assembly.build_conversational_prompt(turn=turn)
            return PreparedChatTurn(
                turn=turn,
                config=resolved,
                evidence=evidence,
                citations=(),
                prompt=prompt,
            )
        evidence = await self.evidence_retriever.retrieve(turn=turn)
        prompt = self.prompt_assembly.build_prompt(turn=turn, evidence=evidence)
        return PreparedChatTurn(
            turn=turn,
            config=resolved,
            evidence=evidence,
            citations=evidence.citations,
            prompt=prompt,
        )

    async def generate_answer(self, prepared: PreparedChatTurn) -> ChatTurnResult:
        attempts = 0
        while True:
            attempts += 1
            try:
                answer = await self.text_generation.generate(
                    turn=prepared.turn,
                    config=prepared.config,
                    prompt=prepared.prompt,
                )
                citation_validation = _validate_citations(
                    answer=answer,
                    evidence_ids=prepared.prompt.evidence_ids,
                )
                return ChatTurnResult(
                    status="answered",
                    answer=answer,
                    evidence=prepared.evidence,
                    citations=prepared.citations,
                    synthesis=SynthesisStatus(
                        state="completed",
                        profile_id=prepared.config.synthesis_profile_id,
                        source_profile_id=prepared.config.source_profile_id,
                        revision_number=prepared.config.revision_number,
                        credential_version_id=prepared.config.credential_version_id,
                        generation_attempts=attempts,
                        context_truncated=prepared.prompt.context_budget.context_truncated,
                        citation_validation=citation_validation,
                    ),
                )
            except GenerationError as exc:
                if exc.is_transient and attempts < self.max_generation_attempts:
                    continue
                return ChatTurnResult(
                    status="evidence_only",
                    answer=None,
                    evidence=prepared.evidence,
                    citations=prepared.citations,
                    synthesis=SynthesisStatus(
                        state="evidence_only",
                        profile_id=prepared.config.synthesis_profile_id,
                        source_profile_id=prepared.config.source_profile_id,
                        revision_number=prepared.config.revision_number,
                        credential_version_id=prepared.config.credential_version_id,
                        generation_attempts=attempts,
                        error_code=exc.code,
                        error_message=exc.message,
                        context_truncated=prepared.prompt.context_budget.context_truncated,
                    ),
                )


def _validate_citations(*, answer: str, evidence_ids: tuple[str, ...]) -> dict[str, object]:
    cited_ids = tuple(dict.fromkeys(re.findall(r"\[([A-Za-z0-9_.:-]+)\]", answer)))
    known_ids = set(evidence_ids)
    unknown_ids = tuple(cited_id for cited_id in cited_ids if cited_id not in known_ids)
    return {
        "cited_ids": list(cited_ids),
        "unknown_ids": list(unknown_ids),
        "has_unknown_citations": bool(unknown_ids),
        "has_citations": bool(cited_ids),
    }
