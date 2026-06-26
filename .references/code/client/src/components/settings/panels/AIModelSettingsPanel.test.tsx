/* @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AIModelSettingsPanel } from "@/components/settings/panels/AIModelSettingsPanel";

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    const { alt = "", src = "" } = props;
    // eslint-disable-next-line @next/next/no-img-element
    return <img alt={String(alt)} src={String(src)} />;
  },
}));

const authState = vi.hoisted(() => ({
  isAdmin: true,
}));

vi.mock("@/stores/auth-store", () => ({
  selectIsAdmin: () => authState.isAdmin,
  useAuthStore: (selector: (state: { user: { role: string } | null }) => unknown) =>
    selector({ user: authState.isAdmin ? { role: "admin" } : { role: "user" } }),
}));

const { aiSettingsApiMock, documentParserSettingsApiMock, fetchChatSynthesisCapabilityMock, knowledgeGraphAdminApiMock } = vi.hoisted(() => ({
  aiSettingsApiMock: {
    get: vi.fn(),
    createSynthesisCandidate: vi.fn(),
    validateSynthesisCandidate: vi.fn(),
    activateSynthesisProfile: vi.fn(),
    setProviderSecret: vi.fn(),
    testProviderSecret: vi.fn(),
  },
  documentParserSettingsApiMock: {
    get: vi.fn(),
  },
  fetchChatSynthesisCapabilityMock: vi.fn(),
  knowledgeGraphAdminApiMock: {
    list: vi.fn(),
    applyProviderConfig: vi.fn(),
  },
}));

const { toastMock } = vi.hoisted(() => ({
  toastMock: {
    error: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("@/lib/api/ai-settings", () => ({
  aiSettingsApi: aiSettingsApiMock,
}));

vi.mock("@/lib/api/chat-query", () => ({
  fetchChatSynthesisCapability: fetchChatSynthesisCapabilityMock,
}));

vi.mock("@/lib/api/document-parser-settings", () => ({
  documentParserSettingsApi: documentParserSettingsApiMock,
}));

vi.mock("@/lib/api/knowledge-graph-admin", () => ({
  knowledgeGraphAdminApi: knowledgeGraphAdminApiMock,
}));

vi.mock("sonner", () => ({
  toast: toastMock,
}));

const baseSettings = {
  defaults: {
    llm_profile_id: "openai",
    embedding_profile_id: "openai-embedding",
  },
  synthesis: {
    active_profile_id: "synth-active",
    profiles: [
      {
        id: "synth-active",
        source_profile_id: "openai",
        source_profile_display_name: "OpenAI GPT-4.1 Mini",
        provider: "openai",
        model: "gpt-4.1-mini",
        is_source_profile_enabled: true,
        credential_version_id: "openai-api-key:v1",
        revision_number: 1,
        supersedes_profile_id: null,
        validation_status: "validated",
        validation_message: "Configuration validation passed",
        validated_at: "2026-06-23T00:00:00Z",
        created_at: "2026-06-23T00:00:00Z",
        is_active: true,
      },
    ],
  },
  profiles: [
    {
      id: "openai",
      kind: "llm",
      provider: "openai",
      display_name: "OpenAI GPT-4.1 Mini",
      model: "gpt-4.1-mini",
      is_enabled: true,
    },
    {
      id: "openai-embedding",
      kind: "embedding",
      provider: "openai",
      display_name: "OpenAI Embedding Large",
      model: "text-embedding-3-large",
      is_enabled: true,
    },
    {
      id: "bedrock-chat",
      kind: "llm",
      provider: "bedrock_openai",
      display_name: "Bedrock Claude",
      model: "claude-3-7-sonnet",
      is_enabled: true,
    },
  ],
  secret_status: {
    OPENAI_API_KEY: "present",
    AWS_BEARER_TOKEN_BEDROCK: "missing",
  },
};

describe("AIModelSettingsPanel", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    authState.isAdmin = true;
    let settingsState = structuredClone(baseSettings);
    aiSettingsApiMock.get.mockImplementation(async () => settingsState);
    aiSettingsApiMock.createSynthesisCandidate.mockImplementation(async ({ source_profile_id }: { source_profile_id: string }) => {
      const created = {
        id: "synth-candidate",
        source_profile_id,
        source_profile_display_name: source_profile_id === "bedrock-chat" ? "Bedrock Claude" : "OpenAI GPT-4.1 Mini",
        provider: source_profile_id === "bedrock-chat" ? "bedrock_openai" : "openai",
        model: source_profile_id === "bedrock-chat" ? "claude-3-7-sonnet" : "gpt-4.1-mini",
        is_source_profile_enabled: true,
        credential_version_id: "v2",
        revision_number: 2,
        supersedes_profile_id: "synth-active",
        validation_status: "pending",
        validation_message: "Pending validation.",
        validated_at: null,
        created_at: "2026-06-23T01:00:00Z",
        is_active: false,
      };
      settingsState = {
        ...settingsState,
        synthesis: {
          ...settingsState.synthesis,
          profiles: [created, ...settingsState.synthesis.profiles],
        },
      };
      return created;
    });
    aiSettingsApiMock.validateSynthesisCandidate.mockImplementation(async (synthesisProfileId: string) => {
      settingsState = {
        ...settingsState,
        synthesis: {
          ...settingsState.synthesis,
          profiles: settingsState.synthesis.profiles.map((item) =>
            item.id === synthesisProfileId
              ? {
                  ...item,
                  validation_status: "validated",
                  validation_message: "Configuration validation passed",
                }
              : item,
          ),
        },
      };
      return {
        synthesis_profile_id: synthesisProfileId,
        success: true,
        message: "Configuration validation passed",
        validation_status: "validated",
      };
    });
    aiSettingsApiMock.activateSynthesisProfile.mockImplementation(async ({ synthesis_profile_id }: { synthesis_profile_id: string }) => {
      settingsState = {
        ...settingsState,
        synthesis: {
          ...settingsState.synthesis,
          active_profile_id: synthesis_profile_id,
          profiles: settingsState.synthesis.profiles.map((item) => ({
            ...item,
            is_active: item.id === synthesis_profile_id,
          })),
        },
      };
      return settingsState;
    });
    aiSettingsApiMock.setProviderSecret.mockResolvedValue({
      ...baseSettings,
      secret_status: {
        OPENAI_API_KEY: "present",
        AWS_BEARER_TOKEN_BEDROCK: "present",
      },
    });
    aiSettingsApiMock.testProviderSecret.mockResolvedValue({
      secret_name: "OPENAI_API_KEY",
      success: true,
      message: "OpenAI credentials are valid.",
    });
    fetchChatSynthesisCapabilityMock.mockResolvedValue({
      state: "ready",
      synthesis_available: true,
    });
    knowledgeGraphAdminApiMock.list.mockResolvedValue([
      {
        id: "fresh",
        domain_id: "fresh",
        display_name: "Fresh",
        workspace: "Fresh",
        service: "fresh",
        base_url: "",
        available: true,
        provider_artifact_stale: false,
        artifact_diagnostics: { issues: [] },
      },
      {
        id: "stale",
        domain_id: "stale",
        display_name: "Stale",
        workspace: "Stale",
        service: "stale",
        base_url: "",
        available: true,
        provider_artifact_stale: true,
        artifact_diagnostics: { issues: ["provider_artifacts_stale"] },
      },
    ]);
    knowledgeGraphAdminApiMock.applyProviderConfig.mockResolvedValue({
      operation: "apply_provider_config",
      status: "succeeded",
    });
  });

  it("renders provider list/detail composition with existing provider logos", async () => {
    render(<AIModelSettingsPanel />);

    const providerGroup = await screen.findByRole("radiogroup", { name: "Model providers" });

    expect(within(providerGroup).getByAltText("OpenAI logo")).toBeTruthy();
    expect(within(providerGroup).getByAltText("AWS logo")).toBeTruthy();
    expect(within(providerGroup).getByAltText("Ollama logo")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 3, name: "OpenAI" })).toBeTruthy();
    expect(screen.getByText("gpt-4.1-mini")).toBeTruthy();
    expect(screen.getByText("text-embedding-3-large")).toBeTruthy();
  });

  it("updates the detail pane when a different provider is selected", async () => {
    render(<AIModelSettingsPanel />);

    const providerGroup = await screen.findByRole("radiogroup", { name: "Model providers" });
    const bedrockItem = within(providerGroup).getByRole("radio", { name: /AWS Bedrock/i });
    await userEvent.click(bedrockItem);

    expect(screen.getByRole("heading", { level: 3, name: "AWS Bedrock" })).toBeTruthy();
    expect(screen.getByLabelText("Credential")).toBeTruthy();
    expect(screen.getByText("claude-3-7-sonnet")).toBeTruthy();
    expect(screen.queryByText("text-embedding-3-large")).toBeNull();
  });

  it("supports arrow-key navigation across provider list items", async () => {
    render(<AIModelSettingsPanel />);

    const providerGroup = await screen.findByRole("radiogroup", { name: "Model providers" });
    const openAiItem = within(providerGroup).getByRole("radio", { name: /OpenAI/i });
    openAiItem.focus();
    fireEvent.keyDown(openAiItem, { key: "ArrowDown", code: "ArrowDown" });

    await waitFor(() => {
      expect(screen.getByRole("heading", { level: 3, name: "AWS Bedrock" })).toBeTruthy();
    });
  });

  it("shows readiness only in the provider list and deployment only in the detail header", async () => {
    render(<AIModelSettingsPanel />);

    const providerGroup = await screen.findByRole("radiogroup", { name: "Model providers" });

    expect(within(providerGroup).getAllByText("Ready").length).toBeGreaterThanOrEqual(1);
    expect(within(providerGroup).getAllByText("Missing key").length).toBeGreaterThanOrEqual(1);
    expect(within(providerGroup).queryByText(/profiles/i)).toBeNull();
    expect(screen.getByRole("heading", { level: 3, name: "OpenAI" }).closest("div")?.parentElement).toBeTruthy();
    expect(screen.getByText("Cloud")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 3, name: "OpenAI" })?.parentElement?.textContent).not.toContain(
      "Missing key",
    );

    const ollamaItem = within(providerGroup).getByRole("radio", { name: /Ollama/i });
    await userEvent.click(ollamaItem);

    expect(within(providerGroup).getAllByText("Ready").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Local")).toBeTruthy();
    expect(screen.queryByText("Local runtime")).toBeTruthy();
  });

  it("keeps credential save reachable for the selected provider", async () => {
    render(<AIModelSettingsPanel />);

    const credentialInput = await screen.findByLabelText("Credential");
    await userEvent.type(credentialInput, "secret-key-value");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(aiSettingsApiMock.setProviderSecret).toHaveBeenCalledWith("OPENAI_API_KEY", {
        value: "secret-key-value",
      });
    });
    expect(toastMock.success).toHaveBeenCalledWith(
      "OPENAI_API_KEY saved. Existing LightRAG Domains need Apply config to use it.",
    );
  });

  it("tests typed provider key and shows success toast", async () => {
    render(<AIModelSettingsPanel />);

    const credentialInput = await screen.findByLabelText("Credential");
    await userEvent.type(credentialInput, "candidate-secret");
    fireEvent.click(screen.getByRole("button", { name: "Test API Key" }));

    await waitFor(() => {
      expect(aiSettingsApiMock.testProviderSecret).toHaveBeenCalledWith("OPENAI_API_KEY", {
        value: "candidate-secret",
      });
    });
    expect(toastMock.success).toHaveBeenCalledWith("OpenAI credentials are valid.");
  });

  it("tests stored provider key when input is empty and shows error toast on failure", async () => {
    aiSettingsApiMock.testProviderSecret.mockResolvedValueOnce({
      secret_name: "OPENAI_API_KEY",
      success: false,
      message: "API key was rejected by the provider.",
    });
    render(<AIModelSettingsPanel />);

    const testButton = await screen.findByRole("button", { name: "Test API Key" });
    await userEvent.click(testButton);

    await waitFor(() => {
      expect(aiSettingsApiMock.testProviderSecret).toHaveBeenCalledWith("OPENAI_API_KEY", undefined);
    });
    expect(toastMock.error).toHaveBeenCalledWith("API key was rejected by the provider.");
  });

  it("does not expose provider controls to non-admin users", () => {
    authState.isAdmin = false;
    render(<AIModelSettingsPanel />);

    expect(screen.getByText("Admin access required")).toBeTruthy();
    expect(screen.queryByRole("radiogroup", { name: "Model providers" })).toBeNull();
  });

  it("shows provider profile status rows", async () => {
    render(<AIModelSettingsPanel />);
    await screen.findByRole("heading", { level: 3, name: "OpenAI" });
    expect(await screen.findByText("gpt-4.1-mini")).toBeTruthy();
    expect(await screen.findByText("text-embedding-3-large")).toBeTruthy();
  });

  it("renders chat synthesis and LightRAG separation copy", async () => {
    render(<AIModelSettingsPanel />);
    expect(await screen.findByText("Chat synthesis")).toBeTruthy();
    expect(screen.getByText("LightRAG domains")).toBeTruthy();
    expect(screen.getByText(/does not change domain embedding snapshots/i)).toBeTruthy();
  });

  it("shows runtime sync status and applies config to stale domains only", async () => {
    render(<AIModelSettingsPanel />);

    expect(await screen.findByText("Runtime sync")).toBeTruthy();
    expect(await screen.findByText("Chat synthesis ready")).toBeTruthy();
    expect(await screen.findByText("1 stale domain")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Apply config to stale domains" }));

    await waitFor(() => {
      expect(knowledgeGraphAdminApiMock.applyProviderConfig).toHaveBeenCalledTimes(1);
      expect(knowledgeGraphAdminApiMock.applyProviderConfig).toHaveBeenCalledWith("stale");
    });
    expect(toastMock.success).toHaveBeenCalledWith("Applied provider config to 1 stale domain.");
  });

  it("creates, validates, and activates synthesis candidates", async () => {
    render(<AIModelSettingsPanel />);

    const createCandidate = await screen.findByRole("button", { name: /Candidate: OpenAI GPT-4.1 Mini/i });
    await userEvent.click(createCandidate);
    await waitFor(() => {
      expect(aiSettingsApiMock.createSynthesisCandidate).toHaveBeenCalledWith({
        source_profile_id: "openai",
      });
    });

    const validateButtons = await screen.findAllByRole("button", { name: "Validate" });
    await userEvent.click(validateButtons[0]);
    await waitFor(() => {
      expect(aiSettingsApiMock.validateSynthesisCandidate).toHaveBeenCalled();
    });

    const activateButtons = await screen.findAllByRole("button", { name: "Activate" });
    await userEvent.click(activateButtons[0]);
    await waitFor(() => {
      expect(aiSettingsApiMock.activateSynthesisProfile).toHaveBeenCalled();
    });
  });
});
