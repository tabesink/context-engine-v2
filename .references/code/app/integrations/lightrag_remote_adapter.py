from pathlib import Path
import re
from typing import Any
from uuid import NAMESPACE_URL, UUID, uuid5

import httpx
from fastapi import HTTPException, status

from app.core.config import get_settings
from app.document_processing.models import SourceChunk
from app.domain.models import Evidence, PageRef, RetrievalMode
from app.integrations.lightrag_domains import resolve_lightrag_domain

_SOURCE_PATH_DOCUMENT_ID_PATTERN = re.compile(
    r"^(?P<document_id>[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})(?:$|[#/:])"
)
_DATA_IMAGE_MARKDOWN_PATTERN = re.compile(r"!\[[^\]]*]\(\s*data:image/[^)]+\)", re.IGNORECASE)


class LightRAGAdapterError(Exception):
    status_code = status.HTTP_502_BAD_GATEWAY

    def __init__(self, message: str, *, provider_request_id: str | None = None):
        super().__init__(message)
        self.provider_request_id = provider_request_id


class LightRAGAuthenticationError(LightRAGAdapterError):
    status_code = status.HTTP_502_BAD_GATEWAY


class LightRAGInvalidResponse(LightRAGAdapterError):
    status_code = status.HTTP_502_BAD_GATEWAY


class LightRAGServiceUnavailable(LightRAGAdapterError):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE


class LightRAGUpstreamError(LightRAGAdapterError):
    status_code = status.HTTP_502_BAD_GATEWAY

    def __init__(
        self,
        message: str,
        *,
        upstream_status: int,
        provider_request_id: str | None = None,
    ):
        super().__init__(message, provider_request_id=provider_request_id)
        self.upstream_status = upstream_status


def lightrag_http_exception(exc: LightRAGAdapterError) -> HTTPException:
    return HTTPException(status_code=exc.status_code, detail=str(exc))


class LightRAGRemoteAdapter:
    def __init__(
        self,
        *,
        base_url: str | None = None,
        api_key: str | None = None,
        timeout_seconds: float | None = None,
        client: httpx.Client | None = None,
    ):
        settings = get_settings()
        if base_url is None and client is None:
            raise ValueError("LightRAG base_url must come from a registered domain")
        self.base_url = (base_url or str(client.base_url)).rstrip("/") if client else base_url.rstrip("/")
        self.api_key = api_key
        self.timeout_seconds = timeout_seconds or settings.lightrag_timeout_seconds
        self.client = client or httpx.Client(base_url=self.base_url, timeout=self.timeout_seconds)

    @classmethod
    def for_domain(cls, domain: str) -> "LightRAGRemoteAdapter":
        resolved = resolve_lightrag_domain(domain=domain)
        return cls(base_url=resolved.base_url, api_key=resolved.api_key)

    def retrieve(
        self,
        *,
        query: str,
        mode: RetrievalMode,
        top_k: int,
        document_ids: list[str] | None,
        domain: str | None = None,
    ) -> list[Evidence]:
        payload = {
            "query": query,
            "mode": self._lightrag_mode(mode),
            "top_k": top_k,
            "chunk_top_k": top_k,
            "include_references": True,
            "include_chunk_content": True,
        }
        if document_ids:
            payload["document_ids"] = document_ids
        if domain:
            payload["domain"] = domain

        response = self.post_json("/query/data", json=payload)
        data = response.get("data")
        if not isinstance(data, dict):
            raise LightRAGInvalidResponse("Invalid LightRAG query response")
        return self._evidence_from_query_data(data, top_k=top_k)

    def upload_document(
        self,
        *,
        file_path: Path,
        filename: str,
        content_type: str,
        metadata: dict | None = None,
        domain: str | None = None,
    ) -> dict[str, Any]:
        form_data: dict[str, str] = {}
        if domain:
            form_data["domain"] = domain
        if metadata:
            for key, value in metadata.items():
                form_data[f"metadata[{key}]"] = str(value)

        with file_path.open("rb") as handle:
            data = self.post_json(
                "/documents/upload",
                data=form_data,
                files={"file": (filename, handle, content_type)},
            )

        return {
            "document_id": data.get("document_id"),
            "track_id": data.get("track_id"),
            "status": self._normalize_upload_status(data.get("status")),
            "message": data.get("message"),
        }

    def ingest_source_chunks(self, *, domain: str, chunks: list[SourceChunk]) -> dict[str, Any]:
        payload = {
            "domain": domain,
            "chunks": [
                {
                    "text": self._text_payload_for_chunk(chunk),
                    "metadata": chunk.metadata
                    | {
                        "document_id": chunk.document_id,
                        "local_document_id": chunk.document_id,
                        "section_id": chunk.section_id,
                        "chunk_id": chunk.chunk_id,
                        "block_ids": chunk.block_ids,
                        "page_start": chunk.page_start,
                        "page_end": chunk.page_end,
                        "asset_ids": chunk.asset_ids,
                    },
                }
                for chunk in chunks
            ],
        }
        try:
            data = self.post_json("/documents/ingest_chunks", json=payload)
        except LightRAGUpstreamError as exc:
            if exc.upstream_status != 404:
                raise
            data = self.post_json("/documents/texts", json=self._texts_payload_from_chunks(chunks))
        return {
            "track_id": data.get("track_id"),
            "status": self._normalize_upload_status(data.get("status")),
            "message": data.get("message"),
        }

    def document_status(self, track_id: str) -> dict[str, Any]:
        data = self.get_json(f"/documents/track_status/{track_id}")
        documents = data.get("documents") if isinstance(data, dict) else None
        first = documents[0] if isinstance(documents, list) and documents else {}
        raw_status = first.get("status")
        return {
            "document_id": first.get("id"),
            "track_id": data.get("track_id", track_id),
            "status": self._normalize_status(raw_status) if raw_status is not None else "indexing",
            "error": first.get("error_msg"),
            "metadata": first.get("metadata") or {},
        }

    def get_json(self, path: str, *, params: dict | None = None) -> dict[str, Any] | list[Any]:
        return self._request_json("GET", path, params=params)

    def post_json(
        self,
        path: str,
        *,
        json: dict | None = None,
        data: dict | None = None,
        files: dict | None = None,
    ) -> dict[str, Any]:
        response = self._request_json("POST", path, json=json, data=data, files=files)
        if not isinstance(response, dict):
            raise LightRAGInvalidResponse("Invalid LightRAG response")
        return response

    def _request_json(self, method: str, path: str, **kwargs):
        headers = {}
        if self.api_key:
            headers["X-API-Key"] = self.api_key
        try:
            response = self.client.request(method, path, headers=headers, **kwargs)
            response.raise_for_status()
            return response.json()
        except httpx.TimeoutException as exc:
            raise LightRAGServiceUnavailable("LightRAG service unavailable") from exc
        except httpx.NetworkError as exc:
            raise LightRAGServiceUnavailable("LightRAG service unavailable") from exc
        except httpx.HTTPStatusError as exc:
            provider_request_id = _provider_request_id(exc.response)
            if exc.response.status_code in {401, 403}:
                raise LightRAGAuthenticationError(
                    "LightRAG authentication failed",
                    provider_request_id=provider_request_id,
                ) from exc
            raise LightRAGUpstreamError(
                "LightRAG upstream request failed",
                upstream_status=exc.response.status_code,
                provider_request_id=provider_request_id,
            ) from exc
        except ValueError as exc:
            raise LightRAGInvalidResponse("Invalid LightRAG response") from exc

    def _evidence_from_query_data(self, data: dict[str, Any], *, top_k: int) -> list[Evidence]:
        chunks = data.get("chunks") or []
        references = {
            item.get("reference_id"): item
            for item in data.get("references", [])
            if isinstance(item, dict) and item.get("reference_id")
        }
        evidence: list[Evidence] = []
        for index, chunk in enumerate(chunks[:top_k]):
            if not isinstance(chunk, dict):
                continue
            reference = references.get(chunk.get("reference_id"), {})
            metadata = chunk.get("metadata") if isinstance(chunk.get("metadata"), dict) else {}
            source_path_document_id = self._document_id_from_source_hints(
                metadata.get("source_path"),
                chunk.get("file_path"),
                reference.get("file_path"),
            )
            external_document_id = (
                chunk.get("document_id")
                or reference.get("document_id")
                or chunk.get("file_path")
            )
            document_id = (
                metadata.get("local_document_id")
                or metadata.get("document_id")
                or source_path_document_id
                or reference.get("document_id")
                or chunk.get("document_id")
                or chunk.get("file_path")
            )
            page_start = chunk.get("page_start") or metadata.get("page_start")
            page_end = chunk.get("page_end") or metadata.get("page_end")
            evidence.append(
                Evidence(
                    id=str(chunk.get("chunk_id") or chunk.get("reference_id") or f"lightrag-{index}"),
                    document_id=self._document_uuid(document_id),
                    source_engine="lightrag",
                    text=str(chunk.get("content") or chunk.get("text") or ""),
                    score=chunk.get("score"),
                    page_ref=PageRef(
                        document_id=self._document_uuid(document_id),
                        page_start=page_start,
                        page_end=page_end,
                    ),
                    metadata=metadata
                    | {
                        "source_path": chunk.get("file_path") or reference.get("file_path"),
                        "reference_id": chunk.get("reference_id"),
                        "external_document_id": external_document_id or document_id,
                    },
                )
            )
        return evidence

    def _document_uuid(self, value: Any) -> UUID:
        if value:
            try:
                return UUID(str(value))
            except ValueError:
                return uuid5(NAMESPACE_URL, str(value))
        return uuid5(NAMESPACE_URL, "lightrag:unknown")

    def _document_id_from_source_hints(self, *values: Any) -> str | None:
        for value in values:
            if not isinstance(value, str):
                continue
            candidate = value.strip()
            if not candidate:
                continue
            match = _SOURCE_PATH_DOCUMENT_ID_PATTERN.match(candidate)
            if match:
                return match.group("document_id")
        return None

    def _lightrag_mode(self, mode: RetrievalMode) -> str:
        if mode in {RetrievalMode.SEMANTIC, RetrievalMode.HYBRID, RetrievalMode.AUTO}:
            return "mix"
        return "naive"

    def _normalize_upload_status(self, value: Any) -> str:
        """Map LightRAG upload/insert response status to app-facing ingestion state."""
        normalized = str(value or "").lower()
        if normalized in {"failed", "failure", "error"}:
            return "failed"
        # Upstream uses "success" / "duplicated" when the file is accepted; indexing continues async.
        if normalized in {"success", "duplicated", "scanning_started", "reprocessing_started"}:
            return "indexing"
        if normalized in {"processed", "ready", "complete", "completed"}:
            return "ready"
        raise LightRAGInvalidResponse(f"Unknown LightRAG upload status: {value!r}")

    def _texts_payload_from_chunks(self, chunks: list[SourceChunk]) -> dict[str, Any]:
        return {
            "texts": [self._text_payload_for_chunk(chunk) for chunk in chunks],
            "file_sources": [self._file_source_for_chunk(chunk) for chunk in chunks],
        }

    @staticmethod
    def _file_source_for_chunk(chunk: SourceChunk) -> str:
        source = (
            chunk.metadata.get("source_path")
            or chunk.metadata.get("filename")
            or chunk.document_id
        )
        return f"{source}#chunk={chunk.chunk_id}"

    @staticmethod
    def _text_payload_for_chunk(chunk: SourceChunk) -> str:
        display_content = chunk.metadata.get("display_content")
        text = display_content if isinstance(display_content, str) and display_content.strip() else chunk.text
        sanitized = _DATA_IMAGE_MARKDOWN_PATTERN.sub("", text)
        sanitized = re.sub(r"\n{3,}", "\n\n", sanitized).strip()
        return sanitized or "Document image asset."

    def _normalize_status(self, value: Any) -> str:
        normalized = str(value or "").lower()
        if normalized in {"processed", "ready", "complete", "completed", "success"}:
            return "ready"
        if normalized in {"processing", "pending", "queued", "indexing"}:
            return "indexing"
        if normalized in {"failed", "failure", "error"}:
            return "failed"
        raise LightRAGInvalidResponse(f"Unknown LightRAG status: {value!r}")


def _provider_request_id(response: httpx.Response) -> str | None:
    for header in ("X-Request-ID", "X-Correlation-ID", "Request-ID"):
        value = response.headers.get(header)
        if value:
            return value
    return None
