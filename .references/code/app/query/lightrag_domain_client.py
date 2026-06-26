from __future__ import annotations

from typing import Any

import httpx
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.integrations.lightrag_domains import resolve_lightrag_domain
from app.query.models import AuthorizedQueryScope, EffectiveRetrievalControls


class LightRAGQueryClientError(Exception):
    def __init__(self, *, status_code: int, code: str, message: str):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message


class LightRAGQueryData(BaseModel):
    entities: list[dict[str, Any]] = Field(default_factory=list)
    relationships: list[dict[str, Any]] = Field(default_factory=list)
    chunks: list[dict[str, Any]] = Field(default_factory=list)
    references: list[dict[str, Any]] = Field(default_factory=list)
    metadata: dict[str, Any] = Field(default_factory=dict)

    @property
    def has_context(self) -> bool:
        return bool(self.entities or self.relationships or self.chunks)


class LightRAGDomainQueryClient:
    def __init__(
        self,
        *,
        timeout_seconds: float | None = None,
        client: httpx.AsyncClient | None = None,
    ):
        settings = get_settings()
        self.timeout_seconds = timeout_seconds or settings.lightrag_timeout_seconds
        self._owns_client = client is None
        self.client = client or httpx.AsyncClient(timeout=self.timeout_seconds)

    async def aclose(self) -> None:
        if self._owns_client:
            await self.client.aclose()

    async def retrieve_data(
        self,
        *,
        query: str,
        scope: AuthorizedQueryScope,
        controls: EffectiveRetrievalControls,
    ) -> LightRAGQueryData:
        endpoint = resolve_lightrag_domain(domain=scope.domain)
        payload = self._payload(
            query=query,
            scope=scope,
            controls=controls,
        )
        headers = {"X-API-Key": endpoint.api_key} if endpoint.api_key else None
        url = f"{endpoint.base_url.rstrip('/')}/query/data"
        try:
            response = await self.client.post(url, json=payload, headers=headers)
            response.raise_for_status()
            body = response.json()
        except httpx.TimeoutException as exc:
            raise LightRAGQueryClientError(
                status_code=504,
                code="retrieval_timeout",
                message="LightRAG retrieval timed out.",
            ) from exc
        except httpx.NetworkError as exc:
            raise LightRAGQueryClientError(
                status_code=503,
                code="retrieval_unavailable",
                message="LightRAG service unavailable.",
            ) from exc
        except httpx.HTTPStatusError as exc:
            raise LightRAGQueryClientError(
                status_code=502,
                code="retrieval_upstream_error",
                message=f"LightRAG retrieval failed ({exc.response.status_code}).",
            ) from exc
        except ValueError as exc:
            raise LightRAGQueryClientError(
                status_code=502,
                code="retrieval_invalid_response",
                message="Invalid LightRAG response.",
            ) from exc
        return self._parse_query_data(body)

    def _payload(
        self,
        *,
        query: str,
        scope: AuthorizedQueryScope,
        controls: EffectiveRetrievalControls,
    ) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "query": query,
            "domain": scope.domain,
            "only_need_context": True,
            "include_references": True,
            "include_chunk_content": True,
            "stream": False,
        }
        if scope.document_ids:
            payload["document_ids"] = scope.document_ids

        for key, value in controls.model_dump(exclude_none=True).items():
            payload[key] = value
        return payload

    def _parse_query_data(self, response_body: Any) -> LightRAGQueryData:
        if not isinstance(response_body, dict):
            raise LightRAGQueryClientError(
                status_code=502,
                code="retrieval_invalid_response",
                message="Invalid LightRAG response.",
            )
        data = response_body.get("data")
        if not isinstance(data, dict):
            raise LightRAGQueryClientError(
                status_code=502,
                code="retrieval_invalid_response",
                message="Invalid LightRAG query response.",
            )

        entities = data.get("entities")
        relationships = data.get("relationships")
        chunks = data.get("chunks")
        references = data.get("references")
        metadata = response_body.get("metadata")

        if not isinstance(entities, list):
            raise LightRAGQueryClientError(
                status_code=502,
                code="retrieval_invalid_response",
                message="Invalid LightRAG entities payload.",
            )
        if not isinstance(relationships, list):
            raise LightRAGQueryClientError(
                status_code=502,
                code="retrieval_invalid_response",
                message="Invalid LightRAG relationships payload.",
            )
        if not isinstance(chunks, list):
            raise LightRAGQueryClientError(
                status_code=502,
                code="retrieval_invalid_response",
                message="Invalid LightRAG chunks payload.",
            )
        if not isinstance(references, list):
            raise LightRAGQueryClientError(
                status_code=502,
                code="retrieval_invalid_response",
                message="Invalid LightRAG references payload.",
            )
        if metadata is not None and not isinstance(metadata, dict):
            raise LightRAGQueryClientError(
                status_code=502,
                code="retrieval_invalid_response",
                message="Invalid LightRAG metadata payload.",
            )

        return LightRAGQueryData(
            entities=[item for item in entities if isinstance(item, dict)],
            relationships=[item for item in relationships if isinstance(item, dict)],
            chunks=[item for item in chunks if isinstance(item, dict)],
            references=[item for item in references if isinstance(item, dict)],
            metadata=metadata or {},
        )

