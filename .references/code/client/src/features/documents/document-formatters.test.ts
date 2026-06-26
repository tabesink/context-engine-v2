import { describe, expect, it } from "vitest";

import { formatBytes, formatModifiedDate, formatModifiedDateTime } from "@/features/documents/document-formatters";

describe("formatBytes", () => {
  it("formats bytes with compact binary units", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(371 * 1024)).toBe("371 KB");
    expect(formatBytes(1.25 * 1024 * 1024)).toBe("1.3 MB");
  });

  it("shows em dash for missing or invalid values", () => {
    expect(formatBytes(null)).toBe("—");
    expect(formatBytes(undefined)).toBe("—");
    expect(formatBytes(-1)).toBe("—");
    expect(formatBytes(Number.NaN)).toBe("—");
  });
});

describe("formatModifiedDate", () => {
  it("formats a compact date string", () => {
    expect(formatModifiedDate("2026-06-14T12:00:00.000Z", "en-CA")).toMatch(/Jun\.? 14/);
  });

  it("shows em dash for missing or invalid values", () => {
    expect(formatModifiedDate(null)).toBe("—");
    expect(formatModifiedDate("not-a-date")).toBe("—");
  });
});

describe("formatModifiedDateTime", () => {
  it("formats detailed date and time output", () => {
    expect(formatModifiedDateTime("2026-06-14T12:34:00.000Z", "en-CA")).toContain("2026");
  });

  it("shows fallback text for missing or invalid values", () => {
    expect(formatModifiedDateTime(null)).toBe("Unknown modification time");
    expect(formatModifiedDateTime("nope")).toBe("Unknown modification time");
  });
});
