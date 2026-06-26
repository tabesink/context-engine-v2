/* @vitest-environment jsdom */

import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { KnowledgeGraphSettingsPanel } from "@/components/settings/panels/KnowledgeGraphSettingsPanel";
import type { KnowledgeGraphDomain } from "@/lib/api/knowledge-graph-admin";

const authState = vi.hoisted(() => ({
  isAdmin: true,
}));

vi.mock("@/stores/auth-store", () => ({
  selectIsAdmin: () => authState.isAdmin,
  useAuthStore: (selector: (state: { user: { role: string } | null }) => unknown) =>
    selector({ user: authState.isAdmin ? { role: "admin" } : { role: "user" } }),
}));

const { knowledgeGraphAdminApiMock, aiSettingsApiMock } = vi.hoisted(() => ({
  knowledgeGraphAdminApiMock: {
    list: vi.fn(),
    create: vi.fn(),
    up: vi.fn(),
    down: vi.fn(),
    applyProviderConfig: vi.fn(),
    remove: vi.fn(),
  },
  aiSettingsApiMock: {
    get: vi.fn(),
  },
}));

vi.mock("@/lib/api/knowledge-graph-admin", () => ({
  knowledgeGraphAdminApi: knowledgeGraphAdminApiMock,
}));

vi.mock("@/lib/api/ai-settings", () => ({
  aiSettingsApi: aiSettingsApiMock,
}));

function buildDomain(overrides: Partial<KnowledgeGraphDomain> = {}): KnowledgeGraphDomain {
  return {
    id: "fatigue",
    display_name: "Fatigue Manuals",
    domain_id: "fatigue",
    workspace: "Fatigue Manuals",
    port: 9621,
    service: "fatigue",
    base_url: "",
    status: "running",
    is_healthy: true,
    lifecycle_state: "running",
    manifest_status: "running",
    management_state: "managed",
    unavailable_reason: null,
    host_port: 9621,
    reachability: {
      ok: true,
      code: null,
      reason_code: null,
      reason: null,
      status_code: 200,
    },
    embedding: {
      profile_id: "embed-default",
      model: "text-embedding-3-large",
      dimensions: 3072,
    },
    ...overrides,
  };
}

describe("KnowledgeGraphSettingsPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authState.isAdmin = true;
    knowledgeGraphAdminApiMock.up.mockResolvedValue(undefined);
    knowledgeGraphAdminApiMock.down.mockResolvedValue(undefined);
    knowledgeGraphAdminApiMock.applyProviderConfig.mockResolvedValue(undefined);
    knowledgeGraphAdminApiMock.remove.mockResolvedValue(undefined);
    knowledgeGraphAdminApiMock.create.mockResolvedValue(undefined);
    aiSettingsApiMock.get.mockResolvedValue({
      defaults: { embedding_profile_id: "embed-default" },
      profiles: [
        {
          id: "embed-default",
          kind: "embedding",
          provider: "openai",
          model: "text-embedding-3-large",
          is_enabled: true,
          dimensions: 3072,
        },
      ],
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("filters cards by search and lifecycle state", async () => {
    knowledgeGraphAdminApiMock.list.mockResolvedValue([
      buildDomain(),
      buildDomain({
        id: "brakes",
        display_name: "Brake Manuals",
        domain_id: "brakes",
        workspace: "Brake Manuals",
        status: "stopped",
        lifecycle_state: "stopped",
        manifest_status: "stopped",
        is_healthy: undefined,
        reachability: null,
        embedding: {
          profile_id: "embed-bge",
          model: "bge-large-en-v1.5",
          dimensions: 1024,
        },
      }),
      buildDomain({
        id: "coolant",
        display_name: "Coolant Alerts",
        domain_id: "coolant",
        workspace: "Coolant Alerts",
        status: "running",
        is_healthy: false,
        lifecycle_state: "running",
        reachability: {
          ok: false,
          code: "lightrag_domain_unreachable",
          reason_code: "connection_refused",
          reason: "Connection refused",
          status_code: 503,
        },
      }),
    ]);

    render(<KnowledgeGraphSettingsPanel />);

    await screen.findByText("Fatigue Manuals");
    expect(screen.getByText("Brake Manuals")).toBeTruthy();
    expect(screen.getByText("Coolant Alerts")).toBeTruthy();

    await userEvent.type(screen.getByRole("textbox", { name: "Search domains" }), "bge-large-en-v1.5");
    await waitFor(() => {
      expect(screen.queryByText("Fatigue Manuals")).toBeNull();
    });
    expect(screen.getByText("Brake Manuals")).toBeTruthy();

    await userEvent.clear(screen.getByRole("textbox", { name: "Search domains" }));
    const runningFilter = screen.getByRole("button", { name: /Running/i });
    await userEvent.click(runningFilter);
    expect(runningFilter.getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => {
      expect(screen.queryByText("Brake Manuals")).toBeNull();
    });
    expect(screen.getByText("Fatigue Manuals")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: /Needs attention/i }));
    await waitFor(() => {
      expect(screen.getByText("Coolant Alerts")).toBeTruthy();
    });
    expect(screen.queryByText("Fatigue Manuals")).toBeNull();
  });

  it("dispatches start, stop, and delete from cards", async () => {
    knowledgeGraphAdminApiMock.list
      .mockResolvedValueOnce([
        buildDomain(),
        buildDomain({
          id: "brakes",
          display_name: "Brake Manuals",
          status: "stopped",
          lifecycle_state: "stopped",
          manifest_status: "stopped",
          is_healthy: undefined,
          reachability: null,
        }),
      ])
      .mockResolvedValue([
        buildDomain(),
        buildDomain({
          id: "brakes",
          display_name: "Brake Manuals",
          status: "stopped",
          lifecycle_state: "stopped",
          manifest_status: "stopped",
          is_healthy: undefined,
          reachability: null,
        }),
      ]);

    render(<KnowledgeGraphSettingsPanel />);
    const fatigueCard = await screen.findByText("Fatigue Manuals");
    const fatigueScope = fatigueCard.closest("article");
    if (!fatigueScope) throw new Error("Fatigue card scope missing");
    await userEvent.click(within(fatigueScope).getByRole("button", { name: "Stop" }));
    await waitFor(() => {
      expect(knowledgeGraphAdminApiMock.down).toHaveBeenCalledWith("fatigue");
    });

    const brakeCard = screen.getByText("Brake Manuals").closest("article");
    if (!brakeCard) throw new Error("Brake card scope missing");
    await userEvent.click(within(brakeCard).getByRole("button", { name: "Start" }));
    await waitFor(() => {
      expect(knowledgeGraphAdminApiMock.up).toHaveBeenCalledWith("brakes");
    });

    await userEvent.click(within(fatigueScope).getByRole("button", { name: "Delete" }));
    const dialog = await screen.findByRole("alertdialog");
    await userEvent.click(within(dialog).getByRole("button", { name: "Delete domain" }));
    await waitFor(() => {
      expect(knowledgeGraphAdminApiMock.remove).toHaveBeenCalledWith("fatigue");
    });
  });

  it("dispatches apply config for provider-stale domains", async () => {
    knowledgeGraphAdminApiMock.list
      .mockResolvedValueOnce([
        buildDomain({
          artifact_diagnostics: {
            status: "stale",
            issues: ["provider_artifacts_stale"],
          },
        }),
      ])
      .mockResolvedValue([
        buildDomain({
          artifact_diagnostics: {
            status: "current",
            issues: [],
          },
        }),
      ]);

    render(<KnowledgeGraphSettingsPanel />);
    const fatigueCard = await screen.findByText("Fatigue Manuals");
    const fatigueScope = fatigueCard.closest("article");
    if (!fatigueScope) throw new Error("Fatigue card scope missing");

    await userEvent.click(within(fatigueScope).getByRole("button", { name: "Apply config" }));

    await waitFor(() => {
      expect(knowledgeGraphAdminApiMock.applyProviderConfig).toHaveBeenCalledWith("fatigue");
    });
  });

  it("opens create sheet from toolbar and create tile", async () => {
    knowledgeGraphAdminApiMock.list.mockResolvedValue([buildDomain()]);

    render(<KnowledgeGraphSettingsPanel />);
    await screen.findByText("Fatigue Manuals");

    await userEvent.click(screen.getByRole("button", { name: "New domain" }));
    expect(screen.getByRole("heading", { name: "Create LightRAG Domain" })).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Create LightRAG Domain" })).toBeNull();
    });

    await userEvent.click(screen.getByRole("button", { name: "Create domain" }));
    expect(screen.getByRole("heading", { name: "Create LightRAG Domain" })).toBeTruthy();
  });

  it("submits create payload and closes sheet after refresh", async () => {
    knowledgeGraphAdminApiMock.list
      .mockResolvedValueOnce([buildDomain()])
      .mockResolvedValue([
        buildDomain(),
        buildDomain({
          id: "new-domain",
          domain_id: "new-domain",
          display_name: "New Domain",
          workspace: "New Domain",
          host_port: 9644,
        }),
      ]);

    render(<KnowledgeGraphSettingsPanel />);
    await screen.findByText("Fatigue Manuals");

    await userEvent.click(screen.getByRole("button", { name: "New domain" }));
    await userEvent.type(screen.getByLabelText("Domain ID"), "new-domain");
    await userEvent.type(screen.getByLabelText("Display name (optional)"), "New Domain");
    await userEvent.click(screen.getByRole("radio", { name: "Use custom port" }));
    await userEvent.type(screen.getByLabelText("Custom port"), "9644");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(() => {
      expect(knowledgeGraphAdminApiMock.create).toHaveBeenCalledWith({
        domain_id: "new-domain",
        display_name: "New Domain",
        host_port: 9644,
        embedding_profile_id: "embed-default",
      });
    });
    await waitFor(() => {
      expect(screen.queryByRole("heading", { name: "Create LightRAG Domain" })).toBeNull();
    });
    expect(await screen.findByText("New Domain")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Domain new-domain created");
  });

  it("keeps the create sheet open with entered values on failed create", async () => {
    knowledgeGraphAdminApiMock.list.mockResolvedValue([buildDomain()]);
    knowledgeGraphAdminApiMock.create.mockRejectedValueOnce(new Error("create exploded"));

    render(<KnowledgeGraphSettingsPanel />);
    await screen.findByText("Fatigue Manuals");

    await userEvent.click(screen.getByRole("button", { name: "New domain" }));
    await userEvent.type(screen.getByLabelText("Domain ID"), "new-domain");
    await userEvent.type(screen.getByLabelText("Display name (optional)"), "New Domain");
    await userEvent.click(screen.getByRole("button", { name: "Create" }));

    await waitFor(() => {
      expect(knowledgeGraphAdminApiMock.create).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByRole("heading", { name: "Create LightRAG Domain" })).toBeTruthy();
    expect((screen.getByLabelText("Domain ID") as HTMLInputElement).value).toBe("new-domain");
    expect((screen.getByLabelText("Display name (optional)") as HTMLInputElement).value).toBe("New Domain");
    expect(screen.getByRole("alert").textContent).toContain("create exploded");
  });
});
