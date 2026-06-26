import { apiRequest } from "@/lib/api/client";
import type {
  DocumentParserProfileTestResult,
  DocumentParserSettingsResponse,
  UpdateDocumentParserSettingsPayload,
} from "@/types/document-parser-settings";

export const documentParserSettingsApi = {
  get() {
    return apiRequest<DocumentParserSettingsResponse>("/admin/document-parser-settings");
  },
  update(payload: UpdateDocumentParserSettingsPayload) {
    return apiRequest<DocumentParserSettingsResponse>("/admin/document-parser-settings", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },
  testProfile(profileId: string) {
    return apiRequest<DocumentParserProfileTestResult>(
      `/admin/document-parser-settings/profiles/${encodeURIComponent(profileId)}/test`,
      {
        method: "POST",
      },
    );
  },
};
