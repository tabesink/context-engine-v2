from dataclasses import dataclass
from pathlib import Path
from typing import Protocol

from app.document_processing.docling_parser import DoclingParser
from app.document_processing.models import DocumentStructure
from app.document_processing.pipeline import TextDoclingParser
from app.domain.document_parsers import DocumentParserProviderKind


class DocumentParser(Protocol):
    def parse(self, *, document_id: str, source_path: Path) -> DocumentStructure:
        ...


@dataclass(frozen=True)
class DocumentParseContext:
    filename: str
    content_type: str | None = None


class DocumentParserProviderFactory:
    _TEXT_SUFFIXES = {".md", ".markdown", ".txt"}
    _SUPPORTED_SUFFIXES = _TEXT_SUFFIXES | {".pdf"}

    def __init__(
        self,
        *,
        text_parser: DocumentParser | None = None,
        docling_parser: DocumentParser | None = None,
    ):
        self._text_parser = text_parser or TextDoclingParser()
        self._docling_parser = docling_parser or DoclingParser()

    def resolve(
        self,
        *,
        filename: str,
        content_type: str | None,
        active_provider: str | None = None,
        provider_parser: DocumentParser | None = None,
    ) -> DocumentParser:
        if active_provider == DocumentParserProviderKind.REDUCTO.value:
            if provider_parser is None:
                raise ValueError("Active parser provider is Reducto but no Reducto parser is configured.")
            return provider_parser
        if self._is_text_document(filename=filename, content_type=content_type):
            return self._text_parser
        return self._docling_parser

    def supports_document(self, *, filename: str, content_type: str | None) -> bool:
        if self._is_text_document(filename=filename, content_type=content_type):
            return True
        suffix = Path(filename).suffix.lower()
        return suffix in self._SUPPORTED_SUFFIXES

    def _is_text_document(self, *, filename: str, content_type: str | None) -> bool:
        normalized_type = (content_type or "").split(";")[0].strip().lower()
        suffix = Path(filename).suffix.lower()
        return normalized_type.startswith("text/") or suffix in self._TEXT_SUFFIXES
