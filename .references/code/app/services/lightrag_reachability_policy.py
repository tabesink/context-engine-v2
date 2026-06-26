from app.core.config import Settings, get_settings
from app.services.lightrag_reachability_service import (
    LightRAGReachabilityReport,
    LightRAGReachabilityService,
)


class LightRAGReachabilityPolicy:
    def __init__(
        self,
        *,
        settings: Settings | None = None,
        service: LightRAGReachabilityService | None = None,
    ):
        self.settings = settings or get_settings()
        self.service = service or LightRAGReachabilityService(settings=self.settings)

    def require_for_upload(self, domain_id: str) -> LightRAGReachabilityReport:
        return self.service.probe(domain_id)

    def probe_for_admin_list(self, domain_id: str) -> LightRAGReachabilityReport:
        return self.service.probe(domain_id)

    def probe_for_readiness(self, domain_id: str) -> LightRAGReachabilityReport:
        return self.service.probe(domain_id)

    def probe_after_deploy(self, domain_id: str) -> LightRAGReachabilityReport:
        return self.service.probe(domain_id)
