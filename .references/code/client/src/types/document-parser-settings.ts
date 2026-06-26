export type DocumentParserProviderKind = "docling" | "reducto";

export type SecretStatus = "present" | "missing";
export type ApiKeyStatus = SecretStatus | "not_required";

export type DocumentParserProfile = {
  id: string;
  provider: DocumentParserProviderKind;
  display_name: string;
  base_url: string | null;
  api_key_env_var: string | null;
  api_key_status: ApiKeyStatus;
  is_enabled: boolean;
  is_active: boolean;
  config: Record<string, unknown>;
};

export type DocumentParserSettingsResponse = {
  active_profile_id: string;
  profiles: DocumentParserProfile[];
  secret_status: Record<string, SecretStatus>;
};

export type UpdateDocumentParserSettingsPayload = {
  active_profile_id: string;
};

export type DocumentParserProfileTestResult = {
  profile_id: string;
  provider: DocumentParserProviderKind;
  success: boolean;
  message: string;
};
