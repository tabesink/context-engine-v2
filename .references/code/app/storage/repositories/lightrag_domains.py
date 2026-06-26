from sqlalchemy import select
from sqlalchemy.orm import Session

from app.domain.models import utc_now
from app.storage.tables import LightRAGDomainRow


_UNSET = object()
ACTIVE_DOMAIN_STATES = {"active", "configuring", "configured", "running", "running_unverified", "stopped", "unhealthy"}
BLOCKED_DOMAIN_STATES = {"archiving", "archived", "deleted", "purging", "purged", "failed", "error"}
HIDDEN_DOMAIN_STATES = {"archived", "deleted", "purged"}


class LightRAGDomainRepository:
    def __init__(self, session: Session):
        self.session = session

    def get(self, domain_id: str) -> LightRAGDomainRow | None:
        return self.session.get(LightRAGDomainRow, domain_id)

    def list_domain_ids_by_state(self, states: set[str]) -> set[str]:
        if not states:
            return set()
        rows = self.session.scalars(
            select(LightRAGDomainRow.id).where(LightRAGDomainRow.state.in_(sorted(states)))
        )
        return set(rows)

    def list(
        self,
        *,
        limit: int = 200,
        offset: int = 0,
        include_hidden: bool = False,
    ) -> list[LightRAGDomainRow]:
        query = select(LightRAGDomainRow)
        if not include_hidden:
            query = query.where(LightRAGDomainRow.state.not_in(sorted(HIDDEN_DOMAIN_STATES)))
        return list(
            self.session.scalars(
                query.order_by(LightRAGDomainRow.created_at.desc())
                .limit(limit)
                .offset(offset)
            )
        )

    def is_active(self, domain_id: str) -> bool:
        row = self.get(domain_id)
        if row is None:
            return True
        return row.state in ACTIVE_DOMAIN_STATES

    def set_state(
        self,
        *,
        domain_id: str,
        state: str,
        display_name: str | None = None,
        health_status: str | None = None,
        error_message: str | None | object = _UNSET,
        metadata: dict | None = None,
    ) -> LightRAGDomainRow:
        return self.upsert(
            domain_id=domain_id,
            display_name=display_name,
            state=state,
            health_status=health_status,
            error_message=error_message,
            metadata=metadata,
        )

    def upsert(
        self,
        *,
        domain_id: str,
        display_name: str | None = None,
        state: str | None = None,
        health_status: str | None = None,
        error_message: str | None | object = _UNSET,
        metadata: dict | None = None,
    ) -> LightRAGDomainRow:
        row = self.get(domain_id)
        if row is None:
            row = LightRAGDomainRow(
                id=domain_id,
                display_name=(display_name or domain_id),
                state=state or "active",
                health_status=health_status,
                error_message=None if error_message is _UNSET else error_message,
                meta=metadata or {},
            )
            self.session.add(row)
        else:
            if display_name is not None:
                row.display_name = display_name
            if state is not None:
                row.state = state
            if health_status is not None:
                row.health_status = health_status
            if error_message is not _UNSET:
                row.error_message = error_message
            if metadata is not None:
                row.meta = metadata
            row.updated_at = utc_now()
        self.session.commit()
        self.session.refresh(row)
        return row

    def mark_configured(
        self,
        *,
        domain_id: str,
        display_name: str,
        health_status: str | None = None,
        metadata: dict,
    ) -> LightRAGDomainRow:
        return self.upsert(
            domain_id=domain_id,
            display_name=display_name,
            state="configured",
            health_status=health_status,
            error_message=None,
            metadata=metadata,
        )

    def mark_configuring(
        self,
        *,
        domain_id: str,
        display_name: str,
        metadata: dict,
    ) -> LightRAGDomainRow:
        return self.upsert(
            domain_id=domain_id,
            display_name=display_name,
            state="configuring",
            health_status=None,
            error_message=None,
            metadata=metadata,
        )

    def mark_archiving(self, domain_id: str) -> LightRAGDomainRow:
        return self.upsert(domain_id=domain_id, state="archiving", health_status="unhealthy", error_message=None)

    def mark_purging(self, domain_id: str, *, metadata: dict | None = None) -> LightRAGDomainRow:
        return self.upsert(
            domain_id=domain_id,
            state="purging",
            health_status="unhealthy",
            error_message=None,
            metadata=metadata,
        )

    def mark_purged(self, domain_id: str) -> LightRAGDomainRow:
        return self.upsert(
            domain_id=domain_id,
            state="purged",
            health_status="unhealthy",
            error_message=None,
        )

    def mark_running(
        self,
        *,
        domain_id: str,
        display_name: str,
        health_status: str,
        metadata: dict,
        error_message: str | None = None,
    ) -> LightRAGDomainRow:
        return self.upsert(
            domain_id=domain_id,
            display_name=display_name,
            state="running",
            health_status=health_status,
            error_message=error_message,
            metadata=metadata,
        )

    def mark_stopped(
        self,
        *,
        domain_id: str,
        display_name: str,
        metadata: dict,
        error_message: str | None = None,
    ) -> LightRAGDomainRow:
        return self.upsert(
            domain_id=domain_id,
            display_name=display_name,
            state="stopped",
            health_status="unhealthy",
            error_message=error_message,
            metadata=metadata,
        )

    def mark_failed(self, domain_id: str, error_message: str, *, metadata: dict | None = None) -> LightRAGDomainRow:
        return self.upsert(
            domain_id=domain_id,
            state="failed",
            health_status="unhealthy",
            error_message=error_message,
            metadata=metadata,
        )

    def mark_deleted(
        self,
        *,
        domain_id: str,
        display_name: str | None = None,
        metadata: dict | None = None,
    ) -> LightRAGDomainRow:
        return self.upsert(
            domain_id=domain_id,
            display_name=display_name,
            state="deleted",
            health_status="unhealthy",
            error_message=None,
            metadata=metadata,
        )
