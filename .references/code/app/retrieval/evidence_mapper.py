from app.domain.models import Evidence
from app.schemas.retrieval import (
    AssetSourceLocator,
    ChunkSourceLocator,
    DocumentSourceLocator,
    EvidenceResponse,
    PageSourceLocator,
    SectionSourceLocator,
    SourceLocator,
)


def _workspace_locator_from_node_id(workspace_node_id: str) -> SourceLocator | None:
    kind, separator, remainder = workspace_node_id.partition(":")
    if not separator:
        return None

    document_id, separator, native_id = remainder.partition(":")
    if not separator:
        if kind == "document" and document_id:
            return DocumentSourceLocator(
                document_id=document_id,
                workspace_node_id=workspace_node_id,
            )
        return None

    if not document_id or not native_id:
        return None

    if kind == "chunk":
        return ChunkSourceLocator(
            document_id=document_id,
            chunk_id=native_id,
            workspace_node_id=workspace_node_id,
        )
    if kind == "section":
        return SectionSourceLocator(
            document_id=document_id,
            section_id=native_id,
            workspace_node_id=workspace_node_id,
        )
    if kind == "page":
        try:
            page_number = int(native_id)
        except ValueError:
            return None
        return PageSourceLocator(
            document_id=document_id,
            page_number=page_number,
            workspace_node_id=workspace_node_id,
        )
    if kind == "asset":
        return AssetSourceLocator(
            document_id=document_id,
            asset_id=native_id,
            workspace_node_id=workspace_node_id,
        )
    return None


def _source_locator_for_evidence(
    *,
    metadata: dict,
    document_id: str,
    chunk_id: str | None,
    section_id: str | None,
    page_start: int | None,
) -> SourceLocator:
    workspace_node_id = metadata.get("workspace_node_id")
    if isinstance(workspace_node_id, str):
        locator = _workspace_locator_from_node_id(workspace_node_id)
        if locator is not None:
            return locator

    if chunk_id:
        workspace_node_id = f"chunk:{document_id}:{chunk_id}"
        return ChunkSourceLocator(
            document_id=document_id,
            chunk_id=chunk_id,
            workspace_node_id=workspace_node_id,
        )
    if section_id:
        workspace_node_id = f"section:{document_id}:{section_id}"
        return SectionSourceLocator(
            document_id=document_id,
            section_id=section_id,
            workspace_node_id=workspace_node_id,
        )
    if page_start is not None:
        workspace_node_id = f"page:{document_id}:{page_start}"
        return PageSourceLocator(
            document_id=document_id,
            page_number=page_start,
            workspace_node_id=workspace_node_id,
        )

    workspace_node_id = f"document:{document_id}"
    return DocumentSourceLocator(
        document_id=document_id,
        workspace_node_id=workspace_node_id,
    )


def to_evidence_response(evidence: Evidence) -> EvidenceResponse:
    metadata = evidence.metadata or {}
    chunk_id = metadata.get("chunk_id")
    if chunk_id is not None and not isinstance(chunk_id, str):
        chunk_id = str(chunk_id)
    page_start = evidence.page_ref.page_start if evidence.page_ref else None
    section_id = evidence.section_ref.section_id if evidence.section_ref else None
    locator = _source_locator_for_evidence(
        metadata=metadata,
        document_id=str(evidence.document_id),
        chunk_id=chunk_id,
        section_id=section_id,
        page_start=page_start,
    )
    workspace_node_id = metadata.get("workspace_node_id") or locator.workspace_node_id

    return EvidenceResponse(
        evidence_id=evidence.id,
        source=locator,
        document_id=str(evidence.document_id),
        source_engine=evidence.source_engine,
        text=evidence.text,
        score=evidence.score,
        page_start=page_start,
        page_end=evidence.page_ref.page_end if evidence.page_ref else None,
        section_title=evidence.section_ref.title if evidence.section_ref else None,
        source_path=metadata.get("source_path"),
        document_title=metadata.get("document_title"),
        chunk_id=chunk_id,
        reference_id=metadata.get("reference_id"),
        workspace_node_id=workspace_node_id,
        metadata=metadata,
    )
