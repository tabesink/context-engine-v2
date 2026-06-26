/* @vitest-environment jsdom */

import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DocumentParsingSettingsPanel } from "@/components/settings/panels/DocumentParsingSettingsPanel";

const authState = vi.hoisted(() => ({
  isAdmin: true,
}));

vi.mock("@/stores/auth-store", () => ({
  selectIsAdmin: () => authState.isAdmin,
  useAuthStore: (selector: (state: { user: { role: string } | null }) => unknown) =>
    selector({ user: authState.isAdmin ? { role: "admin" } : { role: "user" } }),
}));

const { documentParserSettingsApiMock, aiSettingsApiMock, toastMock } = vi.hoisted(() => ({
  documentParserSettingsApiMock: {
    get: vi.fn(),
    update: vi.fn(),
    testProfile: vi.fn(),
  },
  aiSettingsApiMock: {
    setProviderSecret: vi.fn(),
  },
  toastMock: {
    error: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
  },
}));

vi.mock("@/lib/api/document-parser-settings", () => ({
  documentParserSettingsApi: documentParserSettingsApiMock,
}));

vi.mock("@/lib/api/ai-settings", () => ({
  aiSettingsApi: aiSettingsApiMock,
}));

vi.mock("sonner", () => ({
  toast: toastMock,
}));

describe("DocumentParsingSettingsPanel", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    authState.isAdmin = true;

    documentParserSettingsApiMock.get.mockResolvedValue({
      active_profile_id: "docling-local",
      profiles: [
        {
          id: "docling-local",
          provider: "docling",
          display_name: "Docling Local",
          base_url: null,
          api_key_env_var: null,
          api_key_status: "not_required",
          is_enabled: true,
          is_active: true,
          config: {},
        },
        {
          id: "reducto-cloud",
          provider: "reducto",
          display_name: "Reducto Cloud",
          base_url: "https://platform.reducto.ai",
          api_key_env_var: "REDUCTO_API_KEY",
          api_key_status: "missing",
          is_enabled: true,
          is_active: false,
          config: {},
        },
      ],
      secret_status: {
        REDUCTO_API_KEY: "missing",
      },
    });

    documentParserSettingsApiMock.update.mockResolvedValue({
      active_profile_id: "reducto-cloud",
      profiles: [
        {
          id: "docling-local",
          provider: "docling",
          display_name: "Docling Local",
          base_url: null,
          api_key_env_var: null,
          api_key_status: "not_required",
          is_enabled: true,
          is_active: false,
          config: {},
        },
        {
          id: "reducto-cloud",
          provider: "reducto",
          display_name: "Reducto Cloud",
          base_url: "https://platform.reducto.ai",
          api_key_env_var: "REDUCTO_API_KEY",
          api_key_status: "missing",
          is_enabled: true,
          is_active: true,
          config: {},
        },
      ],
      secret_status: {
        REDUCTO_API_KEY: "present",
      },
    });
  });

  it("renders parser provider layout with docling selected by default", async () => {
    render(<DocumentParsingSettingsPanel />);

    expect(await screen.findByText("Document Parser")).toBeTruthy();
    await waitFor(() => {
      expect(screen.getAllByRole("radio").length).toBe(2);
    });
    expect(screen.getAllByText("Docling").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Reducto").length).toBeGreaterThan(0);
    expect(screen.getByRole("switch", { name: "Toggle Docling" })).toBeTruthy();
    expect(screen.getByText("Local runtime")).toBeTruthy();
  });

  it("allows activating reducto via provider toggle when key is present", async () => {
    documentParserSettingsApiMock.get.mockResolvedValue({
      active_profile_id: "docling-local",
      profiles: [
        {
          id: "docling-local",
          provider: "docling",
          display_name: "Docling Local",
          base_url: null,
          api_key_env_var: null,
          api_key_status: "not_required",
          is_enabled: true,
          is_active: true,
          config: {},
        },
        {
          id: "reducto-cloud",
          provider: "reducto",
          display_name: "Reducto Cloud",
          base_url: "https://platform.reducto.ai",
          api_key_env_var: "REDUCTO_API_KEY",
          api_key_status: "present",
          is_enabled: true,
          is_active: false,
          config: {},
        },
      ],
      secret_status: {
        REDUCTO_API_KEY: "present",
      },
    });
    render(<DocumentParsingSettingsPanel />);

    const reductoToggle = await screen.findByRole("switch", { name: "Toggle Reducto" });
    expect((reductoToggle as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(reductoToggle);

    await waitFor(() => {
      expect(documentParserSettingsApiMock.update).toHaveBeenCalledWith({
        active_profile_id: "reducto-cloud",
      });
    });
  });

  it("shows toast when activating reducto without API key", async () => {
    documentParserSettingsApiMock.get.mockResolvedValue({
      active_profile_id: "docling-local",
      profiles: [
        {
          id: "docling-local",
          provider: "docling",
          display_name: "Docling Local",
          base_url: null,
          api_key_env_var: null,
          api_key_status: "not_required",
          is_enabled: true,
          is_active: true,
          config: {},
        },
        {
          id: "reducto-cloud",
          provider: "reducto",
          display_name: "Reducto Cloud",
          base_url: "https://platform.reducto.ai",
          api_key_env_var: "REDUCTO_API_KEY",
          api_key_status: "missing",
          is_enabled: true,
          is_active: false,
          config: {},
        },
      ],
      secret_status: {
        REDUCTO_API_KEY: "missing",
      },
    });
    render(<DocumentParsingSettingsPanel />);

    const reductoToggle = await screen.findByRole("switch", { name: "Toggle Reducto" });
    expect((reductoToggle as HTMLButtonElement).disabled).toBe(false);
    await userEvent.click(reductoToggle);

    expect(toastMock.error).toHaveBeenCalledWith(
      "REDUCTO_API_KEY is missing. Save an API key before activating Reducto.",
    );
    expect(documentParserSettingsApiMock.update).not.toHaveBeenCalled();
  });

  it("deactivates other parsers when one parser is activated", async () => {
    documentParserSettingsApiMock.get.mockResolvedValue({
      active_profile_id: "reducto-cloud",
      profiles: [
        {
          id: "docling-local",
          provider: "docling",
          display_name: "Docling Local",
          base_url: null,
          api_key_env_var: null,
          api_key_status: "not_required",
          is_enabled: true,
          is_active: false,
          config: {},
        },
        {
          id: "reducto-cloud",
          provider: "reducto",
          display_name: "Reducto Cloud",
          base_url: "https://platform.reducto.ai",
          api_key_env_var: "REDUCTO_API_KEY",
          api_key_status: "present",
          is_enabled: true,
          is_active: true,
          config: {},
        },
      ],
      secret_status: {
        REDUCTO_API_KEY: "present",
      },
    });
    documentParserSettingsApiMock.update.mockResolvedValue({
      active_profile_id: "docling-local",
      profiles: [
        {
          id: "docling-local",
          provider: "docling",
          display_name: "Docling Local",
          base_url: null,
          api_key_env_var: null,
          api_key_status: "not_required",
          is_enabled: true,
          is_active: true,
          config: {},
        },
        {
          id: "reducto-cloud",
          provider: "reducto",
          display_name: "Reducto Cloud",
          base_url: "https://platform.reducto.ai",
          api_key_env_var: "REDUCTO_API_KEY",
          api_key_status: "present",
          is_enabled: true,
          is_active: false,
          config: {},
        },
      ],
      secret_status: {
        REDUCTO_API_KEY: "present",
      },
    });
    render(<DocumentParsingSettingsPanel />);

    const doclingToggle = await screen.findByRole("switch", { name: "Toggle Docling" });
    expect(doclingToggle.getAttribute("aria-checked")).toBe("false");
    await userEvent.click(doclingToggle);

    await waitFor(() => {
      expect(documentParserSettingsApiMock.update).toHaveBeenCalledWith({
        active_profile_id: "docling-local",
      });
    });
    await waitFor(() => {
      expect(screen.getByRole("switch", { name: "Toggle Docling" }).getAttribute("aria-checked")).toBe("true");
      expect(screen.getByRole("switch", { name: "Toggle Reducto" }).getAttribute("aria-checked")).toBe("false");
    });
  });

  it("does not expose parser controls to non-admin users", () => {
    authState.isAdmin = false;
    render(<DocumentParsingSettingsPanel />);

    expect(screen.getByText("Admin access required")).toBeTruthy();
    expect(screen.queryByText("Document Parser")).toBeNull();
  });
});
