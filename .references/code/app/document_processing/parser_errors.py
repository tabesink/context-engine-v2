class DocumentParserError(RuntimeError):
    def __init__(self, message: str, *, code: str, provider_request_id: str | None = None):
        super().__init__(message)
        self.code = code
        self.provider_request_id = provider_request_id


class ReductoAuthError(DocumentParserError):
    def __init__(
        self,
        message: str = "Reducto authentication failed. Check REDUCTO_API_KEY and retry.",
        *,
        provider_request_id: str | None = None,
    ):
        super().__init__(message, code="reducto_auth_error", provider_request_id=provider_request_id)


class ReductoProviderError(DocumentParserError):
    def __init__(
        self,
        message: str = "Reducto request failed. Retry or check parser profile settings.",
        *,
        provider_request_id: str | None = None,
    ):
        super().__init__(message, code="reducto_provider_error", provider_request_id=provider_request_id)


class ReductoMalformedResponseError(DocumentParserError):
    def __init__(
        self,
        message: str = "Reducto returned malformed parse data. Retry or verify provider configuration.",
        *,
        provider_request_id: str | None = None,
    ):
        super().__init__(message, code="reducto_malformed_response", provider_request_id=provider_request_id)


class ReductoNetworkError(DocumentParserError):
    def __init__(
        self,
        message: str = "Reducto temporary network failure. Retry ingestion shortly.",
        *,
        provider_request_id: str | None = None,
    ):
        super().__init__(message, code="reducto_network_error", provider_request_id=provider_request_id)
