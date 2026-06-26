from pathlib import Path
from typing import Any

import httpx

from app.document_processing.parser_errors import (
    ReductoAuthError,
    ReductoMalformedResponseError,
    ReductoNetworkError,
    ReductoProviderError,
)


class ReductoClient:
    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        client: httpx.Client | None = None,
        timeout_seconds: float = 30.0,
    ):
        if not base_url.strip():
            raise ValueError("Reducto base URL is required")
        if not api_key.strip():
            raise ValueError("Reducto API key is required")
        if client is None:
            self._client = httpx.Client(
                base_url=base_url.rstrip("/"),
                timeout=timeout_seconds,
                headers={"Authorization": f"Bearer {api_key.strip()}"},
            )
        else:
            client.headers.setdefault("Authorization", f"Bearer {api_key.strip()}")
            self._client = client

    def parse_document(self, *, source_path: Path, config: dict[str, Any] | None) -> dict[str, Any]:
        document_url = self.upload_file(source_path=source_path)
        return self.parse_uploaded_document(document_url=document_url, config=config)

    def validate_connectivity(self) -> None:
        self._request_json(method="GET", url="/health")

    def upload_file(self, *, source_path: Path) -> str:
        try:
            with source_path.open("rb") as handle:
                response = self._client.post("/files", files={"file": (source_path.name, handle)})
        except httpx.RequestError as exc:
            raise ReductoNetworkError() from exc

        payload = self._json_or_raise(response=response)
        provider_request_id = _provider_request_id(response)
        if response.status_code == 401:
            raise ReductoAuthError(provider_request_id=provider_request_id)
        if response.status_code >= 400:
            raise ReductoProviderError(provider_request_id=provider_request_id)
        if not isinstance(payload, dict):
            raise ReductoMalformedResponseError("Reducto upload response must be a JSON object.")
        file_url = payload.get("file_url") or payload.get("document_url") or payload.get("url")
        if not isinstance(file_url, str) or not file_url.strip():
            raise ReductoMalformedResponseError("Reducto upload response missing file URL.")
        return file_url.strip()

    def parse_uploaded_document(
        self, *, document_url: str, config: dict[str, Any] | None
    ) -> dict[str, Any]:
        body = {
            "document_url": document_url,
            "options": config or {},
        }
        payload = self._request_json(method="POST", url="/parse", json=body)
        if not isinstance(payload, dict):
            raise ReductoMalformedResponseError("Reducto parse response must be a JSON object.")

        result = payload.get("result") if isinstance(payload.get("result"), dict) else {}
        result_type = result.get("type")
        if result_type == "url":
            result_url = result.get("url")
            if not isinstance(result_url, str) or not result_url.strip():
                raise ReductoMalformedResponseError("Reducto parse URL result is missing a result URL.")
            fetched_payload = self._request_json(method="GET", url=result_url.strip())
            if not isinstance(fetched_payload, dict):
                raise ReductoMalformedResponseError("Reducto result URL did not return a JSON object.")
            payload = self._merge_pointer_payload(pointer=payload, fetched=fetched_payload)

        if not self._looks_like_parse_payload(payload):
            raise ReductoMalformedResponseError("Reducto parse response is missing required parse payload fields.")
        return payload

    def _request_json(self, *, method: str, url: str, json: dict[str, Any] | None = None) -> Any:
        try:
            response = self._client.request(method, url, json=json)
        except httpx.RequestError as exc:
            raise ReductoNetworkError() from exc
        payload = self._json_or_raise(response=response)
        provider_request_id = _provider_request_id(response)
        if response.status_code == 401:
            raise ReductoAuthError(provider_request_id=provider_request_id)
        if response.status_code >= 400:
            raise ReductoProviderError(provider_request_id=provider_request_id)
        return payload

    def _json_or_raise(self, *, response: httpx.Response) -> Any:
        try:
            return response.json()
        except ValueError as exc:
            raise ReductoMalformedResponseError("Reducto returned malformed JSON.") from exc

    def _merge_pointer_payload(self, *, pointer: dict[str, Any], fetched: dict[str, Any]) -> dict[str, Any]:
        merged = dict(fetched)
        for key in ("job_id", "studio_link", "usage"):
            if key not in merged and key in pointer:
                merged[key] = pointer[key]
        return merged

    def _looks_like_parse_payload(self, payload: dict[str, Any]) -> bool:
        result = payload.get("result")
        if not isinstance(result, dict):
            return False
        if not isinstance(result.get("chunks"), list):
            return False
        return True


def _provider_request_id(response: httpx.Response) -> str | None:
    for header in ("X-Request-ID", "X-Correlation-ID", "Request-ID"):
        value = response.headers.get(header)
        if value:
            return value
    return None
