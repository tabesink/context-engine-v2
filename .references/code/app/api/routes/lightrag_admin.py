import logging
import shutil
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_admin
from app.core.logging import redact_text, structured_log
from app.core.errors import not_found
from app.lightrag_deploy.errors import DomainNotFoundError
from app.lightrag_deploy.models import (
    LightRAGDomain,
    LightRAGDomainCreateRequest,
    LightRAGDomainOperationResult,
    LightRAGDomainRemoveResponse,
)
from app.lightrag_deploy.service import LightRAGDomainService
from app.services.ai_model_settings_service import AIModelSettingsService
from app.services.lightrag_domain_registry import LightRAGDomainRegistry
from app.services.lightrag_domain_view_service import LightRAGDomainReadService
from app.services.model_profile_resolver import ModelProfileResolver
from app.services.secret_crypto import SecretCryptoService
from app.core.config import get_settings
from app.document_processing.storage_paths import DocumentStoragePaths
from app.domain.models import JobStatus, OperationResourceType
from app.storage.repositories.document_processing import DocumentProcessingRepository
from app.storage.repositories.documents import DocumentRepository
from app.storage.db import get_session
from app.storage.repositories.ai_model_settings import AIModelSettingsRepository
from app.storage.repositories.ai_provider_secrets import AIProviderSecretRepository
from app.storage.repositories.jobs import JobRepository
from app.storage.repositories.lightrag_domains import LightRAGDomainRepository
from app.storage.repositories.logs import LogRepository
from app.storage.tables import UserRow

router = APIRouter(tags=["lightrag-domains"])
admin_router = APIRouter(prefix="/admin/lightrag-domains", tags=["lightrag-domains"])
logger = logging.getLogger(__name__)
DIAGNOSTIC_MAX_LINES = 200
DIAGNOSTIC_MAX_BYTES = 64 * 1024


def get_domain_service(session: Session = Depends(get_session)) -> LightRAGDomainService:
    crypto = SecretCryptoService.from_settings(get_settings())
    profile_service = AIModelSettingsService(
        AIModelSettingsRepository(session),
        AIProviderSecretRepository(session, crypto),
    )
    return LightRAGDomainService(profile_resolver=ModelProfileResolver(profile_service))


def get_domain_registry() -> LightRAGDomainRegistry:
    return LightRAGDomainRegistry()


def create_domain(
    request: LightRAGDomainCreateRequest,
    admin: UserRow = Depends(require_admin),
    session: Session = Depends(get_session),
    service: LightRAGDomainService = Depends(get_domain_service),
) -> LightRAGDomain:
    _ensure_deploy_enabled(service)
    operation = _start_domain_operation(
        session,
        operation_type="domain_create",
        domain_id=request.domain_id,
        admin=admin,
        resource_label=request.display_name or request.domain_id,
    )
    domains = LightRAGDomainRepository(session)
    domains.mark_configuring(
        domain_id=request.domain_id,
        display_name=request.display_name or request.domain_id,
        metadata={
            "requested_display_name": request.display_name,
            "requested_host_port": request.host_port,
            "requested_embedding_profile_id": request.embedding_profile_id,
            "requested_make_default": request.make_default,
        },
    )
    try:
        domain = service.create_domain(request)
    except ValueError as exc:
        _fail_domain_operation(session, operation, str(exc))
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        _fail_domain_operation(session, operation, str(exc))
        raise
    domains.mark_configured(
        domain_id=domain.id,
        display_name=domain.display_name,
        health_status="healthy" if domain.is_healthy else None,
        metadata=_domain_metadata(domain, service=service),
    )
    _audit(session, admin, "lightrag.domain.created", domain)
    _succeed_domain_operation(session, operation, f"Domain '{domain.id}' created")
    return domain


def up_domain(
    domain_id: str,
    admin: UserRow = Depends(require_admin),
    session: Session = Depends(get_session),
    service: LightRAGDomainService = Depends(get_domain_service),
) -> LightRAGDomainOperationResult:
    _ensure_deploy_enabled(service)
    operation = _start_domain_operation(
        session,
        operation_type="domain_start",
        domain_id=domain_id,
        admin=admin,
    )
    try:
        result = _operation_or_404(service.up, domain_id)
    except Exception as exc:
        _fail_domain_operation(session, operation, _operation_error_message(exc))
        raise
    domain = service.get_domain(domain_id)
    domains = LightRAGDomainRepository(session)
    existing = domains.get(domain.id)
    metadata = _domain_metadata(
        domain,
        service=service,
        existing=existing.meta if existing and isinstance(existing.meta, dict) else None,
    )
    if result.status == "succeeded":
        domains.mark_running(
            domain_id=domain.id,
            display_name=domain.display_name,
            health_status="healthy" if domain.is_healthy else "unhealthy",
            metadata=metadata,
        )
    else:
        domains.mark_failed(domain.id, result.message or "startup_failed", metadata=metadata)
    _audit(session, admin, "lightrag.domain.started", domain)
    _succeed_domain_operation(session, operation, f"Domain '{domain.id}' started")
    return result


def down_domain(
    domain_id: str,
    admin: UserRow = Depends(require_admin),
    session: Session = Depends(get_session),
    service: LightRAGDomainService = Depends(get_domain_service),
) -> LightRAGDomainOperationResult:
    _ensure_deploy_enabled(service)
    operation = _start_domain_operation(
        session,
        operation_type="domain_stop",
        domain_id=domain_id,
        admin=admin,
    )
    try:
        result = _operation_or_404(service.down, domain_id)
    except Exception as exc:
        _fail_domain_operation(session, operation, _operation_error_message(exc))
        raise
    domain = service.get_domain(domain_id)
    domains = LightRAGDomainRepository(session)
    metadata = {"host_port": domain.host_port, "service_name": domain.service_name}
    if result.status == "succeeded":
        domains.mark_stopped(
            domain_id=domain.id,
            display_name=domain.display_name,
            metadata=metadata,
        )
    else:
        domains.mark_failed(domain.id, result.message or "shutdown_failed", metadata=metadata)
    _audit(session, admin, "lightrag.domain.stopped", domain)
    _succeed_domain_operation(session, operation, f"Domain '{domain.id}' stopped")
    return result


def remove_domain(
    domain_id: str,
    admin: UserRow = Depends(require_admin),
    session: Session = Depends(get_session),
    service: LightRAGDomainService = Depends(get_domain_service),
) -> LightRAGDomainRemoveResponse:
    _ensure_deploy_enabled(service)
    operation = _start_domain_operation(
        session,
        operation_type="domain_delete",
        domain_id=domain_id,
        admin=admin,
    )
    domains = LightRAGDomainRepository(session)
    existing_row = domains.get(domain_id)
    if existing_row is not None:
        domains.mark_archiving(domain_id)
    try:
        result = service.remove(domain_id)
    except DomainNotFoundError as exc:
        if existing_row is None:
            _fail_domain_operation(session, operation, str(exc))
            raise HTTPException(status_code=404, detail=str(exc)) from exc
        result = LightRAGDomainRemoveResponse(id=domain_id, archived=False, permanent=False)
    except Exception as exc:
        _fail_domain_operation(session, operation, str(exc))
        raise
    purge_stats = _purge_domain_documents(session, result.id)
    domains.mark_deleted(
        domain_id=result.id,
        display_name=result.id,
        metadata={
            "archive_path": result.archive_path,
            "archived": result.archived,
            "purged_documents": purge_stats["documents"],
            "purged_original_uploads": purge_stats["uploads"],
            "purged_artifact_roots": purge_stats["artifacts"],
        },
    )
    LogRepository(session).record_audit(
        actor_id=admin.id,
        event="lightrag.domain.archived",
        target_id=result.id,
        metadata={
            "domain_id": result.id,
            "archive_path": result.archive_path,
            "purged_documents": purge_stats["documents"],
            "purged_original_uploads": purge_stats["uploads"],
            "purged_artifact_roots": purge_stats["artifacts"],
        },
    )
    _succeed_domain_operation(session, operation, f"Domain '{result.id}' deleted")
    return result


@router.get("/lightrag/domains")
def list_public_domains(
    _user: UserRow = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> dict[str, list[dict]]:
    views = LightRAGDomainReadService(session).list_public_domains()
    return {"domains": [view.user_payload() for view in views]}


@admin_router.get("")
def list_lightrag_domains(
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    include_reachability: bool = Query(default=False),
    admin: UserRow = Depends(require_admin),
    session: Session = Depends(get_session),
) -> dict[str, list[dict]]:
    del admin
    views = LightRAGDomainReadService(session).list_admin_domains(
        include_reachability=include_reachability,
        limit=limit,
        offset=offset,
    )
    return {"domains": [view.admin_payload() for view in views]}


@admin_router.get("/{domain_id}")
def get_lightrag_domain(
    domain_id: str,
    admin: UserRow = Depends(require_admin),
    session: Session = Depends(get_session),
) -> dict:
    del admin
    views = LightRAGDomainReadService(session).list_admin_domains()
    view = next((entry for entry in views if entry.id == domain_id), None)
    if not view:
        raise not_found("LightRAG domain not found")
    return view.admin_payload()


@admin_router.post("")
def create_lightrag_domain(
    request: LightRAGDomainCreateRequest,
    admin: UserRow = Depends(require_admin),
    session: Session = Depends(get_session),
    service=Depends(get_domain_service),
) -> LightRAGDomain:
    return create_domain(request, admin=admin, session=session, service=service)


@admin_router.post("/{domain_id}/start")
def start_lightrag_domain(
    domain_id: str,
    admin: UserRow = Depends(require_admin),
    session: Session = Depends(get_session),
    service=Depends(get_domain_service),
) -> LightRAGDomainOperationResult:
    return up_domain(domain_id, admin=admin, session=session, service=service)


@admin_router.post("/{domain_id}/stop")
def stop_lightrag_domain(
    domain_id: str,
    admin: UserRow = Depends(require_admin),
    session: Session = Depends(get_session),
    service=Depends(get_domain_service),
) -> LightRAGDomainOperationResult:
    return down_domain(domain_id, admin=admin, session=session, service=service)


@admin_router.post("/{domain_id}/regenerate")
def regenerate_lightrag_domain(
    domain_id: str,
    admin: UserRow = Depends(require_admin),
    session: Session = Depends(get_session),
    service=Depends(get_domain_service),
) -> LightRAGDomainOperationResult:
    _ensure_deploy_enabled(service)
    domains = LightRAGDomainRepository(session)
    row = domains.get(domain_id)
    domain = _domain_from_db_desired_state(row)
    if domain is None:
        raise not_found("LightRAG domain desired state not found")
    operation = _start_domain_operation(
        session,
        operation_type="domain_regenerate",
        domain_id=domain_id,
        admin=admin,
        resource_label=domain.display_name,
    )
    try:
        result = _operation_or_404(lambda _: service.regenerate_artifacts(domain), domain_id)
    except Exception as exc:
        _fail_domain_operation(session, operation, _operation_error_message(exc))
        raise
    domains.upsert(
        domain_id=domain.id,
        display_name=domain.display_name,
        state=row.state if row else "configured",
        health_status=row.health_status if row else None,
        error_message=row.error_message if row else None,
        metadata={
            **_domain_metadata(
                domain,
                service=service,
                existing=row.meta if row and isinstance(row.meta, dict) else None,
            ),
        },
    )
    _audit(session, admin, "lightrag.domain.regenerated", domain)
    _succeed_domain_operation(session, operation, f"Domain '{domain.id}' artifacts regenerated")
    return result


@admin_router.post("/{domain_id}/apply-provider-config")
def apply_lightrag_domain_provider_config(
    domain_id: str,
    admin: UserRow = Depends(require_admin),
    session: Session = Depends(get_session),
    service=Depends(get_domain_service),
) -> LightRAGDomainOperationResult:
    _ensure_deploy_enabled(service)
    domains = LightRAGDomainRepository(session)
    row = domains.get(domain_id)
    domain = _domain_from_db_desired_state(row)
    if domain is None:
        raise not_found("LightRAG domain desired state not found")
    operation = _start_domain_operation(
        session,
        operation_type="domain_apply_provider_config",
        domain_id=domain_id,
        admin=admin,
        resource_label=domain.display_name,
    )
    try:
        result = _operation_or_404(lambda _: service.apply_provider_config(domain), domain_id)
    except Exception as exc:
        _fail_domain_operation(session, operation, _operation_error_message(exc))
        raise

    refreshed = service.get_domain(domain.id)
    existing = domains.get(domain.id)
    metadata = _domain_metadata(
        refreshed,
        service=service,
        existing=existing.meta if existing and isinstance(existing.meta, dict) else None,
    )
    if result.status == "succeeded":
        domains.mark_running(
            domain_id=refreshed.id,
            display_name=refreshed.display_name,
            health_status="healthy" if refreshed.is_healthy else "unhealthy",
            metadata=metadata,
        )
    else:
        domains.mark_failed(refreshed.id, result.message or "apply_provider_config_failed", metadata=metadata)
    _audit(session, admin, "lightrag.domain.provider_config_applied", refreshed)
    _succeed_domain_operation(session, operation, f"Domain '{refreshed.id}' provider config applied")
    return result


@admin_router.get("/{domain_id}/diagnostics")
def get_lightrag_domain_diagnostics(
    domain_id: str,
    tail: int = Query(default=200, ge=1, le=DIAGNOSTIC_MAX_LINES),
    admin: UserRow = Depends(require_admin),
    service: LightRAGDomainService = Depends(get_domain_service),
) -> dict[str, object]:
    _ensure_deploy_enabled(service)
    try:
        logs_path = service.paths.domain_paths(domain_id).logs
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    lines, used_bytes, truncated = _tail_redacted_diagnostics(
        logs_path=logs_path,
        max_lines=tail,
        max_bytes=DIAGNOSTIC_MAX_BYTES,
    )
    structured_log(
        logger,
        logging.INFO,
        "lightrag.domain.diagnostics.opened",
        admin_id=admin.id,
        domain_id=domain_id,
        tail=tail,
        line_count=len(lines),
        truncated=truncated,
    )
    return {
        "domain_id": domain_id,
        "tail": tail,
        "max_bytes": DIAGNOSTIC_MAX_BYTES,
        "line_count": len(lines),
        "byte_count": used_bytes,
        "truncated": truncated,
        "lines": lines,
    }


@admin_router.delete("/{domain_id}")
def delete_lightrag_domain(
    domain_id: str,
    admin: UserRow = Depends(require_admin),
    session: Session = Depends(get_session),
    service=Depends(get_domain_service),
) -> LightRAGDomainRemoveResponse:
    return remove_domain(domain_id, admin=admin, session=session, service=service)


def _ensure_deploy_enabled(service: LightRAGDomainService) -> None:
    if not service.settings.enabled:
        raise HTTPException(status_code=400, detail="LightRAG deployment is disabled")


def _operation_or_404(operation, domain_id: str) -> LightRAGDomainOperationResult:
    try:
        result = operation(domain_id)
    except DomainNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if result.status != "succeeded":
        is_port_conflict = _is_domain_port_conflict(result.message)
        is_provider_config_missing = _is_provider_config_missing(result.message)
        raise HTTPException(
            status_code=409 if is_port_conflict else 400 if is_provider_config_missing else 502,
            detail={
                "code": (
                    "lightrag_domain_port_conflict"
                    if is_port_conflict
                    else "lightrag_domain_provider_config_missing"
                    if is_provider_config_missing
                    else "lightrag_domain_operation_failed"
                ),
                "domain_id": result.id,
                "operation": result.operation,
                "status": result.status,
                "service_name": result.service_name,
                "message": result.message,
            },
        )
    return result


def _is_domain_port_conflict(message: str | None) -> bool:
    if not message:
        return False
    normalized = message.lower()
    return "port " in normalized and "already in use by container" in normalized


def _is_provider_config_missing(message: str | None) -> bool:
    if not message:
        return False
    normalized = message.lower()
    return "missing required provider secret" in normalized


def _domain_metadata(
    domain: LightRAGDomain,
    *,
    service: LightRAGDomainService,
    existing: dict | None = None,
) -> dict:
    metadata = dict(existing or {})
    metadata.update(
        {
            "host_port": domain.host_port,
            "service_name": domain.service_name,
            "desired_manifest": domain.to_manifest_dict(),
        }
    )
    provider_snapshot = None
    if hasattr(service, "provider_artifact_snapshot"):
        provider_snapshot = service.provider_artifact_snapshot(domain)
    if provider_snapshot is not None:
        metadata["provider_artifact"] = provider_snapshot
    return metadata


def _start_domain_operation(
    session: Session,
    *,
    operation_type: str,
    domain_id: str,
    admin: UserRow,
    resource_label: str | None = None,
):
    operation = JobRepository(session).create_operation(
        operation_type=operation_type,
        resource_type=OperationResourceType.DOMAIN,
        resource_id=domain_id,
        requested_by_user_id=admin.id,
        metadata={"resource_label": resource_label or domain_id},
        stage="register_upload",
        message=f"Queued {operation_type.replace('_', ' ')}",
    )
    return JobRepository(session).mark_operation_running(
        operation,
        stage="push_to_lightrag",
        message=f"Running {operation_type.replace('_', ' ')}",
    )


def _succeed_domain_operation(session: Session, operation, message: str) -> None:
    JobRepository(session).mark_operation_succeeded(operation, stage="complete", message=message)


def _fail_domain_operation(session: Session, operation, message: str) -> None:
    JobRepository(session).mark_operation_failed(
        operation,
        error_message=message,
        stage="failed",
        message=message,
    )


def _operation_error_message(exc: Exception) -> str:
    if isinstance(exc, HTTPException):
        return str(exc.detail)
    return str(exc)


def _domain_from_db_desired_state(row) -> LightRAGDomain | None:
    if row is None or not isinstance(row.meta, dict):
        return None
    desired_manifest = row.meta.get("desired_manifest")
    if not isinstance(desired_manifest, dict):
        return None
    return LightRAGDomain.model_validate(desired_manifest)


def _audit(session: Session, admin: UserRow, event: str, domain: LightRAGDomain) -> None:
    LogRepository(session).record_audit(
        actor_id=admin.id,
        event=event,
        target_id=domain.id,
        metadata={
            "domain_id": domain.id,
            "host_port": domain.host_port,
            "service_name": domain.service_name,
        },
    )


def _tail_redacted_diagnostics(
    *,
    logs_path: Path,
    max_lines: int,
    max_bytes: int,
) -> tuple[list[str], int, bool]:
    if not logs_path.is_dir():
        return [], 0, False
    files = sorted((path for path in logs_path.iterdir() if path.is_file()), key=lambda path: path.stat().st_mtime)
    if not files:
        return [], 0, False
    raw_lines: list[str] = []
    for file_path in files:
        raw_lines.extend(_read_tail_lines(file_path, max_bytes=max_bytes))
    kept_reversed: list[str] = []
    used_bytes = 0
    for line in reversed(raw_lines):
        sanitized = redact_text(line.strip())
        if not sanitized:
            continue
        line_size = len(sanitized.encode("utf-8")) + 1
        if used_bytes + line_size > max_bytes:
            break
        kept_reversed.append(sanitized)
        used_bytes += line_size
        if len(kept_reversed) >= max_lines:
            break
    kept = list(reversed(kept_reversed))
    truncated = len(kept) < len([line for line in raw_lines if line.strip()])
    return kept, used_bytes, truncated


def _read_tail_lines(file_path: Path, *, max_bytes: int) -> list[str]:
    with file_path.open("rb") as handle:
        handle.seek(0, 2)
        size = handle.tell()
        if size > max_bytes:
            handle.seek(size - max_bytes)
        else:
            handle.seek(0)
        return handle.read().decode("utf-8", errors="replace").splitlines()


def _purge_domain_documents(session: Session, domain_id: str) -> dict[str, int]:
    documents = DocumentRepository(session)
    processing = DocumentProcessingRepository(session)
    jobs = JobRepository(session)
    settings = get_settings()
    storage_root = settings.storage_root.resolve()
    storage_paths = DocumentStoragePaths(storage_root=storage_root)

    domain_documents = documents.list_all_by_lightrag_domain(domain_id)
    document_ids = [document.id for document in domain_documents]
    for job in jobs.list_by_document_ids(document_ids):
        if job.status in {JobStatus.QUEUED.value, JobStatus.RUNNING.value}:
            jobs.set_status(job, status=JobStatus.CANCELED)

    deleted_uploads = 0
    deleted_artifacts = 0
    for document in domain_documents:
        upload_path = _resolve_upload_path(document.storage_path, storage_root=storage_root)
        if upload_path and upload_path.exists():
            upload_path.unlink(missing_ok=True)
            deleted_uploads += 1
        artifact_root = storage_paths.document_root(document.id)
        if artifact_root.exists():
            shutil.rmtree(artifact_root, ignore_errors=True)
            deleted_artifacts += 1

    processing.delete_by_document_ids(document_ids)
    jobs.clear_document_references(document_ids)
    deleted_documents = documents.hard_delete_by_ids(document_ids)
    return {
        "documents": deleted_documents,
        "uploads": deleted_uploads,
        "artifacts": deleted_artifacts,
    }


def _resolve_upload_path(raw_path: str, *, storage_root: Path) -> Path | None:
    candidate = Path(raw_path)
    resolved = candidate if candidate.is_absolute() else candidate.resolve()
    resolved = resolved.resolve()
    if not resolved.is_relative_to(storage_root):
        return None
    return resolved
