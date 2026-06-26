from __future__ import annotations

from app.chat_synthesis.models import ChatTurn, GenerationError, ResolvedSynthesisConfig, SynthesisMessagePlan
from app.query.answer_provider import AnswerProviderError, OpenAICompatibleAnswerProvider

_TRANSIENT_PROVIDER_CODES = {"answer_provider_unavailable"}


class OpenAICompatibleTextGeneration:
    def __init__(self, *, provider: OpenAICompatibleAnswerProvider | None = None) -> None:
        self.provider = provider or OpenAICompatibleAnswerProvider()

    async def generate(
        self,
        *,
        turn: ChatTurn,
        config: ResolvedSynthesisConfig,
        prompt: SynthesisMessagePlan,
    ) -> str:
        try:
            return await self.provider.complete_answer(
                provider=config.provider,
                base_url=config.base_url,
                model=config.model,
                api_key=config.api_key or "",
                messages=[
                    {"role": message.role, "content": message.content}
                    for message in prompt.messages
                ],
            )
        except AnswerProviderError as exc:
            raise GenerationError(
                code=exc.code,
                message=exc.message,
                is_transient=exc.code in _TRANSIENT_PROVIDER_CODES,
            ) from exc
