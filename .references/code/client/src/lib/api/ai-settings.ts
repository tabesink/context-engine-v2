import { apiRequest } from "@/lib/api/client";
import type {
  AISynthesisProfile,
  AIModelProfile,
  AISettingsResponse,
  ActivateSynthesisProfilePayload,
  CreateSynthesisCandidatePayload,
  CreateProfilePayload,
  ModelProfileTestResult,
  ProviderSecretTestResult,
  SynthesisProfileValidationResult,
  TestProviderSecretPayload,
  UpdateDefaultsPayload,
  UpdateProfilePayload,
  UpsertProviderSecretPayload,
} from "@/types/ai-settings";

export const aiSettingsApi = {
  get() {
    return apiRequest<AISettingsResponse>("/admin/ai-settings");
  },
  updateDefaults(payload: UpdateDefaultsPayload) {
    return apiRequest<AISettingsResponse>("/admin/ai-settings/defaults", {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },
  createProfile(payload: CreateProfilePayload) {
    return apiRequest<AIModelProfile>("/admin/ai-settings/profiles", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  updateProfile(profileId: string, payload: UpdateProfilePayload) {
    return apiRequest<AIModelProfile>(`/admin/ai-settings/profiles/${encodeURIComponent(profileId)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },
  testProfile(profileId: string) {
    return apiRequest<ModelProfileTestResult>(
      `/admin/ai-settings/profiles/${encodeURIComponent(profileId)}/test`,
      { method: "POST" },
    );
  },
  createSynthesisCandidate(payload: CreateSynthesisCandidatePayload) {
    return apiRequest<AISynthesisProfile>("/admin/ai-settings/synthesis/candidates", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  validateSynthesisCandidate(synthesisProfileId: string) {
    return apiRequest<SynthesisProfileValidationResult>(
      `/admin/ai-settings/synthesis/candidates/${encodeURIComponent(synthesisProfileId)}/validate`,
      {
        method: "POST",
      },
    );
  },
  activateSynthesisProfile(payload: ActivateSynthesisProfilePayload) {
    return apiRequest<AISettingsResponse>("/admin/ai-settings/synthesis/activate", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },
  setProviderSecret(secretName: string, payload: UpsertProviderSecretPayload) {
    return apiRequest<AISettingsResponse>(
      `/admin/ai-settings/provider-secrets/${encodeURIComponent(secretName)}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
  },
  testProviderSecret(secretName: string, payload?: TestProviderSecretPayload) {
    return apiRequest<ProviderSecretTestResult>(
      `/admin/ai-settings/provider-secrets/${encodeURIComponent(secretName)}/test`,
      {
        method: "POST",
        body: payload ? JSON.stringify(payload) : undefined,
      },
    );
  },
  clearProviderSecret(secretName: string) {
    return apiRequest<AISettingsResponse>(
      `/admin/ai-settings/provider-secrets/${encodeURIComponent(secretName)}`,
      {
        method: "DELETE",
      },
    );
  },
};
