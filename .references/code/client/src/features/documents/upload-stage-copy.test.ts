import { describe, expect, it } from "vitest";

import { getUploadStageCopy } from "@/features/documents/upload-stage-copy";

describe("getUploadStageCopy", () => {
  it("maps browser-local states before registration", () => {
    expect(getUploadStageCopy({ localState: "selected" }).primaryLabel).toBe("selected");
    expect(getUploadStageCopy({ localState: "uploading" }).primaryLabel).toBe("uploading file");
  });

  it("maps parser stages to compact pre-LightRAG copy", () => {
    const checking = getUploadStageCopy({ stage: "validate_parser_provider" });
    const parsing = getUploadStageCopy({ stage: "parse_document_structure" });
    const saving = getUploadStageCopy({ stage: "persist_canonical_structure" });

    expect(checking.primaryLabel).toBe("checking parser");
    expect(parsing.primaryLabel).toBe("parsing document");
    expect(saving.primaryLabel).toBe("saving structure");
    expect(checking.isLightragPhase).toBe(false);
    expect(parsing.isLightragPhase).toBe(false);
    expect(parsing.hintLabel).toBe("Context Engine is building document structure before LightRAG.");
  });

  it("maps LightRAG submission and remote indexing stages", () => {
    expect(getUploadStageCopy({ stage: "submit_to_lightrag" }).primaryLabel).toBe("submitting to LightRAG");
    expect(getUploadStageCopy({ stage: "poll_remote_indexing" }).primaryLabel).toBe("waiting on LightRAG");
    expect(getUploadStageCopy({ lifecycleState: "remote_indexing" }).primaryLabel).toBe("waiting on LightRAG");
    expect(
      getUploadStageCopy({ stage: "submit_to_lightrag", domainLabel: "fatigue-manuals" }).hintLabel,
    ).toBe("Selected LightRAG Domain: fatigue-manuals");
  });

  it("maps terminal states with distinct tones", () => {
    expect(getUploadStageCopy({ lifecycleState: "ready" }).stateTone).toBe("ready");
    expect(getUploadStageCopy({ lifecycleState: "failed" }).stateTone).toBe("failed");
    expect(getUploadStageCopy({ lifecycleState: "canceled" }).stateTone).toBe("canceled");
  });

  it("falls back to lifecycle and preserves raw diagnostics", () => {
    const copy = getUploadStageCopy({
      stage: "unknown_stage_name",
      lifecycleState: "parser",
      message: "Parsing document structure",
    });

    expect(copy.primaryLabel).toBe("parsing document");
    expect(copy.rawStage).toBe("unknown_stage_name");
    expect(copy.rawMessage).toBe("Parsing document structure");
  });

  it("surfaces stale hints based on whether LightRAG started", () => {
    expect(getUploadStageCopy({ lifecycleState: "queued", isStale: true }).staleHintLabel).toBe(
      "Worker status may be stale.",
    );
    expect(getUploadStageCopy({ lifecycleState: "remote_indexing", isStale: true }).staleHintLabel).toBe(
      "Remote indexing status may be stale.",
    );
  });
});
