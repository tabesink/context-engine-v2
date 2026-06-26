from dataclasses import dataclass
from pathlib import Path

from app.core.config import get_settings
from app.core.errors import not_found


@dataclass(frozen=True)
class DocumentPreviewFile:
    path: Path
    media_type: str
    filename: str


class DocumentPreviewService:
    def __init__(self, *, access_policy, storage_root: Path | None = None):
        self.access_policy = access_policy
        self.storage_root = (storage_root or get_settings().storage_root).resolve()

    def get_preview_file(self, *, user, document_id: str) -> DocumentPreviewFile:
        document = self.access_policy.get_readable_document_or_404(user=user, document_id=document_id)
        self._validate_preview_representation(document.content_type, document.filename)
        path = self._resolve_source_path(document.storage_path)
        if not path.is_file():
            raise not_found("Document preview not found")
        return DocumentPreviewFile(
            path=path,
            media_type="application/pdf",
            filename=document.filename,
        )

    def _validate_preview_representation(self, content_type: str, filename: str) -> None:
        normalized_type = (content_type or "").strip().casefold()
        normalized_filename = (filename or "").strip().casefold()
        is_pdf = normalized_type == "application/pdf" or normalized_filename.endswith(".pdf")
        if not is_pdf:
            raise not_found("Document preview not found")

    def _resolve_source_path(self, raw_path: str) -> Path:
        candidate_path = Path(raw_path)
        candidates = (
            [candidate_path]
            if candidate_path.is_absolute()
            else [candidate_path, self.storage_root / candidate_path]
        )
        for candidate in candidates:
            resolved = candidate.resolve()
            if resolved.is_relative_to(self.storage_root):
                return resolved
        raise not_found("Document preview not found")
