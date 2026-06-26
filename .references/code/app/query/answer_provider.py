from __future__ import annotations

from typing import Any

import httpx

_OPENAI_COMPATIBLE_PROVIDERS = {"openai", "bedrock_openai"}


class AnswerProviderError(Exception):
    def __init__(self, *, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


class OpenAICompatibleAnswerProvider:
    def __init__(
        self,
        *,
        timeout_seconds: float = 60.0,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._owns_client = client is None
        self.client = client or httpx.AsyncClient(timeout=timeout_seconds)

    async def aclose(self) -> None:
        if self._owns_client:
            await self.client.aclose()

    async def complete_answer(
        self,
        *,
        provider: str,
        base_url: str,
        model: str,
        api_key: str,
        messages: list[dict[str, str]],
    ) -> str:
        if provider not in _OPENAI_COMPATIBLE_PROVIDERS:
            raise AnswerProviderError(
                code="answer_provider_not_supported",
                message="Selected answer provider is not supported.",
            )
        if not base_url.strip():
            raise AnswerProviderError(
                code="answer_provider_invalid_config",
                message="Selected answer provider is not configured.",
            )

        payload = {"model": model, "messages": messages, "stream": False}
        headers = {"Authorization": f"Bearer {api_key}"}
        url = f"{base_url.rstrip('/')}/chat/completions"
        try:
            response = await self.client.post(url, json=payload, headers=headers)
            response.raise_for_status()
        except httpx.TimeoutException as exc:
            raise AnswerProviderError(
                code="answer_provider_unavailable",
                message="Answer provider is unavailable.",
            ) from exc
        except httpx.NetworkError as exc:
            raise AnswerProviderError(
                code="answer_provider_unavailable",
                message="Answer provider is unavailable.",
            ) from exc
        except httpx.HTTPStatusError as exc:
            raise AnswerProviderError(
                code="answer_provider_upstream_error",
                message=f"Answer provider request failed ({exc.response.status_code}).",
            ) from exc
        try:
            parsed = response.json()
        except ValueError as exc:
            raise AnswerProviderError(
                code="answer_provider_invalid_response",
                message="Answer provider returned invalid response.",
            ) from exc
        return _extract_completion_content(parsed)


def _extract_completion_content(payload: Any) -> str:
    if not isinstance(payload, dict):
        raise AnswerProviderError(
            code="answer_provider_invalid_response",
            message="Answer provider returned invalid response.",
        )
    choices = payload.get("choices")
    if not isinstance(choices, list) or not choices:
        raise AnswerProviderError(
            code="answer_provider_invalid_response",
            message="Answer provider returned invalid response.",
        )
    choice = choices[0]
    if not isinstance(choice, dict):
        raise AnswerProviderError(
            code="answer_provider_invalid_response",
            message="Answer provider returned invalid response.",
        )
    message = choice.get("message")
    if not isinstance(message, dict):
        raise AnswerProviderError(
            code="answer_provider_invalid_response",
            message="Answer provider returned invalid response.",
        )
    content = message.get("content")
    if isinstance(content, str):
        return content
    if isinstance(content, list):
        text_parts = []
        for item in content:
            if isinstance(item, dict) and isinstance(item.get("text"), str):
                text_parts.append(item["text"])
        if text_parts:
            return "".join(text_parts)
    raise AnswerProviderError(
        code="answer_provider_invalid_response",
        message="Answer provider returned invalid response.",
    )
