import { beforeEach, describe, expect, it, vi } from "vitest";

import { documentParserSettingsApi } from "@/lib/api/document-parser-settings";

describe("documentParserSettingsApi", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        localStorage: {
          getItem: vi.fn(() => "parser-token"),
        },
      },
    });
  });

  it("loads parser settings from admin endpoint", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          active_profile_id: "docling-local",
          profiles: [],
          secret_status: { REDUCTO_API_KEY: "missing" },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    await documentParserSettingsApi.get();

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/admin/document-parser-settings",
      expect.objectContaining({ credentials: "include" }),
    );
  });

  it("updates active parser profile", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          active_profile_id: "reducto-cloud",
          profiles: [],
          secret_status: { REDUCTO_API_KEY: "missing" },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    await documentParserSettingsApi.update({ active_profile_id: "reducto-cloud" });

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/admin/document-parser-settings",
      expect.objectContaining({
        method: "PUT",
        body: JSON.stringify({ active_profile_id: "reducto-cloud" }),
      }),
    );
  });

  it("runs profile validation test", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          profile_id: "reducto-cloud",
          provider: "reducto",
          success: false,
          message: "Missing required secret: REDUCTO_API_KEY",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    await documentParserSettingsApi.testProfile("reducto-cloud");

    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8010/admin/document-parser-settings/profiles/reducto-cloud/test",
      expect.objectContaining({
        method: "POST",
      }),
    );
  });
});
