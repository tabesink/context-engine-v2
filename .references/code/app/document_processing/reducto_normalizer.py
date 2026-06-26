from collections.abc import Iterable

from app.document_processing.models import (
    DocumentBlock,
    DocumentPage,
    DocumentSection,
    DocumentStructure,
    SourceChunk,
)


def normalize_reducto_payload(
    *,
    document_id: str,
    source_file: str,
    payload: dict,
    parser_profile: str | None = None,
    parser_version: str | None = None,
) -> DocumentStructure:
    result = payload.get("result") if isinstance(payload.get("result"), dict) else {}
    chunks = _as_list(result.get("chunks"))
    parser_job_id = _as_str(payload.get("job_id")) or _as_str(result.get("job_id"))
    usage = payload.get("usage") if isinstance(payload.get("usage"), dict) else {}
    result_type = _as_str(result.get("type"))

    section = DocumentSection(
        section_id=f"{document_id}-sec-1",
        document_id=document_id,
        title="Extracted Content",
        level=1,
        page_start=None,
        page_end=None,
    )

    blocks: list[DocumentBlock] = []
    source_chunks: list[SourceChunk] = []
    block_ids_by_chunk: dict[str, list[str]] = {}
    page_numbers: set[int] = set()

    for chunk_index, chunk in enumerate(chunks, start=1):
        chunk_dict = chunk if isinstance(chunk, dict) else {}
        chunk_id = _as_str(chunk_dict.get("id")) or f"{document_id}-source-chunk-{chunk_index}"
        chunk_blocks = _as_list(chunk_dict.get("blocks"))
        block_ids: list[str] = []

        for block_index, block in enumerate(chunk_blocks, start=1):
            block_dict = block if isinstance(block, dict) else {}
            block_id = _as_str(block_dict.get("id")) or f"{document_id}-block-{len(blocks) + 1}"
            canonical_type = _map_block_type(_as_str(block_dict.get("type")))
            page_number = _extract_page_number(block_dict)
            bbox = block_dict.get("bbox") if isinstance(block_dict.get("bbox"), dict) else None
            if page_number is None and isinstance(bbox, dict):
                page_number = _extract_int(bbox.get("page"))
            if page_number is not None:
                page_numbers.add(page_number)

            metadata = {
                "provider_block_type": _as_str(block_dict.get("type")) or "Unknown",
            }
            if "confidence" in block_dict:
                metadata["confidence"] = block_dict.get("confidence")
            if isinstance(block_dict.get("granular_confidence"), dict):
                metadata["granular_confidence"] = block_dict.get("granular_confidence")
            if _as_str(block_dict.get("image_url")):
                metadata["provider_image_url"] = _as_str(block_dict.get("image_url"))

            blocks.append(
                DocumentBlock(
                    block_id=block_id,
                    document_id=document_id,
                    section_id=section.section_id,
                    type=canonical_type,
                    text=_as_str(block_dict.get("content"))
                    or _as_str(block_dict.get("text"))
                    or "",
                    page_start=page_number,
                    page_end=page_number,
                    reading_order=block_index,
                    bbox=bbox,
                    metadata=metadata,
                )
            )
            block_ids.append(block_id)

        block_ids_by_chunk[chunk_id] = block_ids
        chunk_text = _as_str(chunk_dict.get("embed")) or _as_str(chunk_dict.get("content")) or ""
        chunk_metadata = {"provider_chunk_id": chunk_id}
        if _as_str(chunk_dict.get("content")):
            chunk_metadata["display_content"] = _as_str(chunk_dict.get("content"))

        source_chunks.append(
            SourceChunk(
                chunk_id=chunk_id,
                document_id=document_id,
                section_id=section.section_id,
                block_ids=block_ids,
                text=chunk_text,
                page_start=_extract_page_range(block_ids, blocks)[0],
                page_end=_extract_page_range(block_ids, blocks)[1],
                metadata=chunk_metadata,
            )
        )

    section.block_ids = [block.block_id for block in blocks]
    if page_numbers:
        section.page_start = min(page_numbers)
        section.page_end = max(page_numbers)

    parser_metadata = {
        "studio_link": _as_str(payload.get("studio_link")),
        "result_type": result_type,
        "usage": usage,
        "credits": _extract_credits(payload, usage),
    }
    parser_metadata = {key: value for key, value in parser_metadata.items() if value not in (None, "", {})}

    pages = [DocumentPage(page_number=page_number) for page_number in sorted(page_numbers)]

    return DocumentStructure(
        document_id=document_id,
        source_file=source_file,
        parser="reducto",
        parser_profile=parser_profile,
        parser_job_id=parser_job_id,
        parser_version=parser_version,
        parser_metadata=parser_metadata,
        pages=pages,
        sections=[section],
        blocks=blocks,
        source_chunks=source_chunks,
    )


def _as_list(value: object) -> list:
    if isinstance(value, list):
        return value
    return []


def _as_str(value: object) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _extract_int(value: object) -> int | None:
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        return int(value)
    if isinstance(value, str):
        try:
            return int(value)
        except ValueError:
            return None
    return None


def _extract_page_number(block: dict) -> int | None:
    return _extract_int(block.get("page")) or _extract_int(block.get("page_number"))


def _extract_page_range(block_ids: Iterable[str], blocks: list[DocumentBlock]) -> tuple[int | None, int | None]:
    index = {block.block_id: block for block in blocks}
    pages = [
        block.page_start
        for block_id in block_ids
        if (block := index.get(block_id)) is not None and block.page_start is not None
    ]
    if not pages:
        return (None, None)
    return (min(pages), max(pages))


def _extract_credits(payload: dict, usage: dict) -> int | None:
    credits = _extract_int(payload.get("credits"))
    if credits is not None:
        return credits
    return _extract_int(usage.get("credits"))


def _map_block_type(provider_type: str | None) -> str:
    normalized = (provider_type or "").strip().lower()
    if normalized in {"text", "paragraph"}:
        return "paragraph"
    if normalized in {"title", "heading", "section_header", "section-header"}:
        return "heading"
    if normalized in {"table"}:
        return "table"
    if normalized in {"figure", "picture"}:
        return "figure"
    if normalized in {"image"}:
        return "image"
    if normalized in {"caption"}:
        return "caption"
    if normalized in {"list", "list_item", "list-item"}:
        return "list"
    if normalized in {"code", "code_block", "code-block"}:
        return "code"
    return "unknown"
