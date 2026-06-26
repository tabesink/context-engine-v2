from __future__ import annotations

import re
from uuid import NAMESPACE_URL, UUID, uuid5

from app.chat_synthesis.models import ChatTurn, Citation, EvidenceSet, EvidenceSnippet, RetrievalError
from app.query.lightrag_domain_client import (
    LightRAGDomainQueryClient,
    LightRAGQueryClientError,
    LightRAGQueryData,
)
from app.query.models import AuthorizedQueryScope, EffectiveRetrievalControls

_SOURCE_PATH_DOCUMENT_ID_PATTERN = re.compile(
    r"^(?P<document_id>[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})(?:$|[#/:])"
)
_SOURCE_PATH_CHUNK_ID_PATTERN = re.compile(r"(?:^|[#/?&])chunk[=-](?P<chunk_id>[^#/?&]+)")


class LightRAGEvidenceRetriever:
    def __init__(self, *, client: LightRAGDomainQueryClient | None = None) -> None:
        self.client = client or LightRAGDomainQueryClient()

    async def retrieve(self, *, turn: ChatTurn) -> EvidenceSet:
        scope = AuthorizedQueryScope(
            domain=turn.domain_id,
            document_ids=list(turn.document_ids) if turn.document_ids else None,
        )
        controls = EffectiveRetrievalControls()
        try:
            retrieval_data = await self.client.retrieve_data(
                query=turn.question,
                scope=scope,
                controls=controls,
            )
        except LightRAGQueryClientError as exc:
            raise RetrievalError(code=exc.code, message=exc.message) from exc

        snippets = tuple(_map_snippets(retrieval_data=retrieval_data))
        citations = tuple(_map_citations(retrieval_data.references))
        return EvidenceSet(
            snippets=snippets,
            citations=citations,
            retrieval_metadata=dict(retrieval_data.metadata),
        )


def _map_snippets(*, retrieval_data: LightRAGQueryData) -> list[EvidenceSnippet]:
    references = {
        item.get("reference_id"): item for item in retrieval_data.references if item.get("reference_id")
    }
    snippets: list[EvidenceSnippet] = []
    for index, chunk in enumerate(retrieval_data.chunks):
        reference = references.get(chunk.get("reference_id"), {})
        metadata = chunk.get("metadata") if isinstance(chunk.get("metadata"), dict) else {}
        source_path_document_id = _document_id_from_source_hints(
            metadata.get("source_path"),
            chunk.get("file_path"),
            reference.get("file_path"),
        )
        external_document_id = (
            chunk.get("document_id")
            or reference.get("document_id")
            or chunk.get("file_path")
        )
        source_chunk_id = _source_chunk_id_from_hints(
            metadata.get("source_chunk_id"),
            metadata.get("chunk_id"),
            chunk.get("file_path"),
            metadata.get("source_path"),
            reference.get("file_path"),
            chunk.get("chunk_id"),
        )
        document_id = (
            metadata.get("local_document_id")
            or metadata.get("document_id")
            or source_path_document_id
            or reference.get("document_id")
            or chunk.get("document_id")
            or chunk.get("file_path")
        )
        snippet_id = str(chunk.get("chunk_id") or chunk.get("reference_id") or f"lightrag-{index}")
        snippets.append(
            EvidenceSnippet(
                id=snippet_id,
                text=str(chunk.get("content") or chunk.get("text") or ""),
                document_id=_document_id_or_none(document_id),
                score=chunk.get("score"),
                metadata=metadata
                | {
                    "source_path": chunk.get("file_path") or reference.get("file_path"),
                    "reference_id": chunk.get("reference_id"),
                    "external_document_id": external_document_id or document_id,
                    "chunk_id": source_chunk_id,
                },
            )
        )
    return snippets


def _map_citations(references: list[dict[str, object]]) -> list[Citation]:
    citations: list[Citation] = []
    for item in references:
        citations.append(
            Citation(
                reference_id=str(item["reference_id"]) if item.get("reference_id") is not None else None,
                source_path=str(item["file_path"]) if item.get("file_path") is not None else None,
                document_id=str(item["document_id"]) if item.get("document_id") is not None else None,
            )
        )
    return citations


def _document_id_or_none(value: object) -> str | None:
    if value is None:
        return None
    try:
        return str(UUID(str(value)))
    except ValueError:
        return str(uuid5(NAMESPACE_URL, str(value)))


def _document_id_from_source_hints(*values: object) -> str | None:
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


def _source_chunk_id_from_hints(*values: object) -> str | None:
    for index, value in enumerate(values):
        if value is None:
            continue
        candidate = str(value).strip()
        if not candidate:
            continue
        if index < 2 or index == len(values) - 1:
            return candidate
        if not isinstance(value, str):
            continue
        match = _SOURCE_PATH_CHUNK_ID_PATTERN.search(candidate)
        if match:
            return match.group("chunk_id")
    return None
