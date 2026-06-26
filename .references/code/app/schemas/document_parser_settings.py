from pydantic import BaseModel, Field

class DocumentParserProfileResponse(BaseModel):
    id: str
    provider: str
    display_name: str
    base_url: str | None = None
    api_key_env_var: str | None = None
    api_key_status: str
    is_enabled: bool = True
    is_active: bool = False
    config: dict = Field(default_factory=dict)


class DocumentParserSettingsResponse(BaseModel):
    active_profile_id: str
    profiles: list[DocumentParserProfileResponse]
    secret_status: dict[str, str]


class UpdateDocumentParserSettingsRequest(BaseModel):
    active_profile_id: str = Field(min_length=2, max_length=128)


class DocumentParserProfileTestResult(BaseModel):
    profile_id: str
    provider: str
    success: bool
    message: str
