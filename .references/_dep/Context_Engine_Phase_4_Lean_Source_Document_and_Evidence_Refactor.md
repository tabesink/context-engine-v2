# Context Engine — Phase 4 Lean Source Document and Evidence Refactor

**Status:** Greenfield architecture decision and coding-agent implementation plan  
**Scope:** One source document per Knowledge Domain; source ownership; parser normalization; derived source manifest; source artifacts; deterministic index units; private LightRAG handoff; evidence identity; source-viewer resolution; preparation, retry, cancel, and delete.  
**Depends on:** Context Engine product and permissions; Knowledge Domain; Provider / model lifecycle; Lean Runtime and Storage Boundary.  
**Does not define:** Domain lifecycle, Docker deployment, provider credential storage, final chat synthesis, browser chat behavior, SSE, or LightRAG retrieval policy. Those belong to the adjacent slices.

---

## 1. Decision Summary

Phase 4 makes Context Engine the owner of the **source-document layer** and keeps LightRAG the owner of the **retrieval-index layer**.

```text
raw source file
→ one selected parser
→ parser-neutral derived manifest
→ deterministic source-aware index units
→ one private pre-chunked LightRAG handoff
→ LightRAG vectors, graph, and retrieval
```

A Knowledge Domain has **zero or one active primary SourceDocument**. The product is not a multi-document library, document-management system, or generic content workspace.

The lean storage decision is:

```text
Application database:
  SourceDocument + LightRAGIndexBinding + existing generic operation/audit records

.data/domains/<domain-id>/source/:
  original/   immutable upload
  derived/    one immutable source manifest, parser output, and artifacts
```

Do not create separate database tables for canonical blocks, source artifacts, pages, sections, index units, parser chunks, or retrieval citations. For this small one-document-per-domain application, the derived manifest is the canonical structured source record. It is immutable for a document revision and is loaded only by trusted Context Engine server code.

```mermaid
flowchart LR
    A[Administrator Upload] --> B[Immutable Original Source]
    B --> C[Parser: Docling or Reducto]
    C --> D[Normalize into Source Manifest]
    D --> E[Build Structure-Aware Index Units]
    E --> F[Private Pre-Chunked LightRAG Handoff]
    F --> G[LightRAG Embeddings + Graph + Vectors]

    G --> H[Structured Retrieval Reference]
    H --> I[Phase 4 Manifest Resolution]
    I --> J[Authorized Source Viewer]
```

### Final ownership

```text
Context Engine owns:
raw source → parser selection → parser normalization → source artifacts
→ source manifest → index-unit boundaries → LightRAG binding
→ source navigation → authorization → local cleanup.

LightRAG owns:
embedding → vector persistence → graph extraction → graph persistence
→ hybrid retrieval → post-handoff indexing state.

Phase 5 consumes:
active source + ready binding + mapped source evidence.
```

---

## 2. Phase 4 Invariants

1. **One active source per domain.** A domain has zero or one non-deleted `SourceDocument`.
2. **The original is retained.** The immutable uploaded file is the canonical raw source for preview, deterministic retry, and future replacement-domain re-ingestion.
3. **One parser profile per indexed source.** Parser selection belongs to the domain index profile and locks after the first successful end-to-end index completion.

`DEV NOTES: can we build low entorpy app architecture with a non-one parser profile - meaning the admin should be free to switch the parser wihtout effecting any downstream LightRAG functions`

4. **One derived manifest per revision.** Canonical blocks, artifacts, and index units live together in one immutable revision manifest under `source/derived/`.
5. **One index-unit strategy in v1.** Use `structure_token_v1`; do not expose runtime chunk-strategy selection or retain an experimental strategy registry in the product path.
6. **One logical LightRAG document.** A source revision is handed to LightRAG as one logical source document, not as a collection of ordinary upstream documents.
7. **No semantic retrieval in Context Engine.** Index units are mapping and handoff artifacts. They are never queried locally by vector, BM25, graph, or text-fallback retrieval.
8. **Evidence identity is explicit.** A LightRAG retrieval hit is usable only when it returns a stable source-unit identity that resolves to the current binding and manifest.
9. **No text-derived citation recovery.** Context Engine never infers source identity by parsing a returned chunk, filename, file path, or workspace path.
10. **No LightRAG status mirror.** After handoff acceptance, LightRAG remains authoritative for indexing status, retry, cancellation, and deletion progress.
11. **No raw storage exposure.** Browser clients never receive source filesystem paths, parser temporary URLs, workspace paths, LightRAG IDs as authorization keys, or raw artifact storage references.
12. **Delete is cross-system.** A source document is removed locally only after its bound LightRAG logical document/index has been removed or a safe retryable cleanup state is recorded.

---

## 3. Minimal Durable State

### 3.1 Application database

Keep only records that are necessary to identify the active source, bind it to LightRAG, and coordinate safe operations.

```ts
type SourceDocument = {
  id: string;
  domainId: string;
  revision: number;

  originalFilename: string;
  contentType: string;
  contentSha256: string;
  originalFileRef: string;

  parserProfileId: string;
  derivedManifestRef: string | null;

  createdAt: string;
  deletedAt: string | null;
};

type LightRAGIndexBinding = {
  id: string;
  domainId: string;
  sourceDocumentId: string;
  revision: number;

  logicalDocumentKey: string;
  lightragDocumentId: string | null;
  latestTrackId: string | null;

  indexProfileFingerprint: string;
  handoffAcceptedAt: string | null;
  deletedAt: string | null;
};
```

Required constraint:

```text
UNIQUE active SourceDocument per domain
where deleted_at is null
```

Use the existing generic operation/audit record for source preparation and local cleanup. Do not add dedicated operation, source-status, parser-status, index-unit, artifact, citation, or retrieval-event tables.

### 3.2 Filesystem record

Use the approved unified domain root.

```text
.data/
  domains/
    <domain-id>/
      source/
        original/
          <revision>-<sanitized-filename>
        derived/
          <revision>/
            source-manifest.v1.json
            parser-output.json
            artifacts/
              <artifact files>
      workspace/      # LightRAG only
      logs/           # LightRAG only
```

`parser-output.json` is retained for diagnosis and one-time re-normalization only. It is not a browser contract and it is never sent to LightRAG as retrieval text.

### 3.3 Derived source manifest

The manifest is a file-format contract, not a new service layer.

```ts
type SourceLocation = {
  pageNumber?: number;
  sectionPath: string[];
  boundingBox?: {
    coordinateSpace: "normalized_page";
    left: number;
    top: number;
    width: number;
    height: number;
  };
};

type SourceBlock = {
  id: string;
  ordinal: number;
  kind: "text" | "table" | "figure" | "equation";
  role?: "body" | "title" | "section_heading" | "caption" | "list_item" | "other";
  content: string;
  location: SourceLocation;
  artifactId?: string;
};

type SourceArtifact = {
  id: string;
  kind: "figure_image" | "table_render" | "equation_image" | "page_preview";
  storageRef: string;
  contentType: string;
  location?: SourceLocation;
  attachedToBlockId?: string;
};

type IndexUnit = {
  id: string;
  ordinal: number;
  indexText: string;
  sourceBlockIds: string[];
};

type SourceManifestV1 = {
  schemaVersion: "source-manifest-v1";
  documentId: string;
  domainId: string;
  revision: number;
  parser: {
    kind: "docling" | "reducto";
    version: string;
    configurationFingerprint: string;
  };
  source: {
    originalFileRef: string;
    originalFilename: string;
    contentType: string;
    contentSha256: string;
  };
  rawParserOutputRef: string;
  blocks: SourceBlock[];
  artifacts: SourceArtifact[];
  indexUnits: IndexUnit[];
  createdAt: string;
};
```

The manifest provides all data needed for source viewing and evidence mapping. It intentionally does not model pages, sections, chunks, images, entities, relationships, or embeddings as independent database entities.

---

## 4. Parser and Index-Unit Construction

### 4.1 Parser selection

The domain’s locked index profile identifies one parser: `docling` or `reducto`.

Use two explicit private normalization functions selected by a small switch. Do not create a parser marketplace, plugin registry, generic adapter framework, or parser-specific UI model.

```ts
function parseAndNormalize(
  profile: { parser: "docling" | "reducto" },
  request: ParseSourceRequest,
): Promise<SourceManifestDraft> {
  switch (profile.parser) {
    case "docling":
      return normalizeDocling(request);
    case "reducto":
      return normalizeReducto(request);
  }
}
```

Both paths must produce the same `SourceManifestV1` semantics:

| Source concept | Manifest representation |
|---|---|
| Heading / paragraph / list | `SourceBlock.kind = text` with an optional role |
| Table | `SourceBlock.kind = table`, optional rendered artifact |
| Figure | `SourceBlock.kind = figure`, optional image artifact |
| Equation | `SourceBlock.kind = equation` only when parser output is trustworthy |
| Page and section | `SourceLocation` metadata |
| Parser-specific fields | Remain only in `parser-output.json` |

Never fabricate equations from OCR-like text. Preserve an uncertain representation as text or figure content instead.

### 4.2 One production index-unit builder

Use only `structure_token_v1` in the greenfield product.

```text
manifest blocks in document order
→ omit repeated header/footer furniture by fixed policy
→ prepend deterministic document-title and heading-path context
→ keep tables, figure captions, and equations intact where practical
→ split only oversized structural groups by the locked token budget
→ preserve small overlap only across forced splits
→ record every included SourceBlock ID
```

The exact `indexText` is stored in the source manifest because it is both the LightRAG handoff content and the retrievable evidence context used by Phase 5 after successful identity mapping.

Do not add:

```text
per-upload strategy choices
LLM-generated chunk summaries
automatic strategy selection
semantic chunking models
local embedding experiments in the product path
```

Those are later offline evaluation concerns, not greenfield runtime behavior.

---

## 5. Private LightRAG Pre-Chunked Handoff

### 5.1 Stable private contract

Context Engine calls one narrow private adapter after the manifest is complete.

```ts
type PreChunkedHandoff = {
  logicalDocumentKey: string;
  sourceName: string;
  units: Array<{
    sourceUnitId: string;
    text: string;
  }>;
};

type PreChunkedHandoffAccepted = {
  lightragDocumentId: string | null;
  trackId: string | null;
};
```

The private adapter may use a pinned LightRAG capability such as separator-only insertion internally. That implementation detail must not leak into browser, source-manifest, or Phase 5 contracts.

### 5.2 Non-negotiable compatibility gate

The exact pinned LightRAG image and private adapter must prove this round trip:

```text
IndexUnit.id
→ private handoff
→ one LightRAG indexed chunk boundary
→ structured LightRAG retrieval evidence.sourceUnitId
→ current LightRAGIndexBinding
→ SourceManifest.indexUnits[id]
```

A LightRAG retrieval item is unusable unless the private retrieval contract returns an explicit `sourceUnitId` or an equivalent opaque, deterministic unit reference.

Do not hide identifiers in `indexText`, infer IDs from text, split one source into many ordinary LightRAG documents, or create a broad LightRAG fork. If the exact pin cannot return an opaque unit reference, implement the smallest private metadata extension beside the indexed chunk and return it in the private retrieval output.

### 5.3 Binding lifecycle

```text
manifest complete
→ create / update binding with logicalDocumentKey
→ private handoff accepted
→ store accepted LightRAG document / track identifiers
→ LightRAG performs its own indexing
→ Phase 5 checks current readiness when a user queries
```

The binding stores identity and immutable handoff facts only. It does not mirror pipeline stages, counters, retry states, or progress percentages.

---

## 6. Ingestion, Status, Retry, Cancel, and Delete

### 6.1 Preparation and post-handoff ownership

```mermaid
sequenceDiagram
    participant A as Administrator
    participant CE as Context Engine
    participant P as Parser
    participant FS as Source Files
    participant LR as Private LightRAG

    A->>CE: Upload one source document
    CE->>FS: Store immutable original
    CE->>P: Parse and normalize
    P-->>CE: Parser result
    CE->>FS: Write manifest and artifacts
    CE->>CE: Build IndexUnits
    CE->>LR: Private pre-chunked handoff
    LR-->>CE: Accepted document / track identifiers
    CE->>CE: Persist LightRAGIndexBinding
    Note over LR: LightRAG owns all later index processing
```

Before acceptance, Context Engine uses one existing generic source-preparation operation. Its internal phase may be one of:

```ts
type SourcePreparationPhase =
  | "parsing"
  | "building_index_units"
  | "handing_off";
```

After LightRAG accepts the handoff, Context Engine reads its approved native document/pipeline status only when the UI or a query-eligibility check needs it. It does not write that state into Context Engine tables.

### 6.2 User-facing wording

Keep user wording simpler than the internal operation state:

| Owner | UI wording |
|---|---|
| Context Engine preparation | Reading document / Preparing knowledge-base content |
| LightRAG after acceptance | Indexing knowledge base |
| Ready binding and LightRAG-ready document | Ready |
| Safe failure | Could not prepare document / Indexing could not complete |

### 6.3 Retry and cancel

| Situation | Owner | Correct action |
|---|---|---|
| File validation fails | Context Engine | Reject; corrected upload required |
| Parser / normalization / unit build fails | Context Engine | Retry deterministic preparation from retained original source |
| Handoff uncertain or fails | Context Engine | Reconcile the binding and idempotency before another handoff |
| LightRAG indexing fails after accepted handoff | LightRAG | Proxy only its pinned retry / reprocess capability |
| Cancel before accepted handoff | Context Engine | Cancel preparation; retain original source for retry |
| Cancel after accepted handoff | LightRAG | Proxy approved cancellation; no local progress mirror |

### 6.4 Delete

```text
1. Require administrator authorization.
2. Fence new preparation, retry, and query-eligibility success for the source.
3. Cancel active Context Engine preparation when present.
4. Ask LightRAG to delete the bound logical document/index when a binding exists.
5. Verify or safely retain a retryable upstream-cleanup state.
6. Remove original source, derived manifest, artifacts, and binding only after upstream cleanup succeeds.
7. Record one existing generic cleanup/audit outcome.
```

Do not recreate a deleted LightRAG index to recover local cleanup. If local deletion fails after upstream deletion, retain only the safe cleanup operation and retry filesystem/database cleanup.

---

## 7. Source Viewer and Phase 5 Evidence Contract

### 7.1 What Phase 4 provides

Phase 4 exposes trusted server-side functions, not a generic source registry.

```ts
type ResolvedSourceEvidence = {
  // Server-only grounding text; never sent verbatim as storage metadata.
  indexText: string;

  // Browser-safe citation card fields.
  sourceRef: string;
  documentTitle: string;
  excerpt: string;
  pageNumber?: number;
  sectionPath: string[];
  artifactAvailable: boolean;
};

resolveActiveSource(domainId): Promise<{
  source: SourceDocument;
  binding: LightRAGIndexBinding;
}>;

resolveMappedEvidence(input: {
  domainId: string;
  sourceUnitId: string;
  expectedBindingId: string;
}): Promise<ResolvedSourceEvidence | null>;

resolveSourceViewerRef(input: {
  domainId: string;
  sourceRef: string;
  authenticatedUserId: string;
}): Promise<AuthorizedSourceView>;
```

`sourceRef` is opaque to the browser. It contains no storage path and is always re-authorized when opened. It may resolve to one index unit and its linked blocks, page location, section path, and optional artifact preview.

### 7.2 What Phase 5 must do

Phase 5 must:

```text
1. accept a LightRAG retrieval hit only if sourceUnitId maps through the current binding;
2. use the manifest’s stored IndexUnit.indexText as grounded answer context;
3. show only the mapped ResolvedSourceEvidence payload;
4. suppress every unmapped hit;
5. treat all-unmapped retrieval as no grounded context.
```

Phase 5 must not inspect `source/derived/` directly, use raw parser output, or derive evidence from returned text.

---

## 8. Minimal API Surface

```http
POST   /admin/domains/{domainId}/source-document
GET    /domains/{domainId}/source-document
GET    /domains/{domainId}/source-document/processing
POST   /admin/domains/{domainId}/source-document/preparation/cancel
POST   /admin/domains/{domainId}/source-document/preparation/retry
POST   /admin/domains/{domainId}/source-document/retry-index
DELETE /admin/domains/{domainId}/source-document
GET    /domains/{domainId}/source-view/{sourceRef}
```

Rules:

- All write routes require administrator authorization on the server.
- Standard authenticated users may read safe document readiness and open authorized source views for domains they can query.
- `sourceRef` is never accepted as a replacement for domain authorization.
- The browser never submits a LightRAG document ID, track ID, workspace, file path, parser configuration, or source manifest path.

---

## 9. Delivery Scope and Acceptance Criteria

### Deliver

- one-source-per-domain constraint;
- immutable original-file storage;
- `SourceDocument` and `LightRAGIndexBinding` records;
- one derived `SourceManifestV1` file per source revision;
- Docling and Reducto normalization functions;
- `structure_token_v1` index-unit construction;
- narrow private pre-chunked LightRAG adapter;
- explicit source-unit identity compatibility test;
- source-viewer resolution through opaque references;
- preparation / retry / cancel / delete behavior using existing generic operations;
- query-facing mapped-evidence resolver.

### Acceptance criteria

- A domain cannot have two active source documents.
- A source revision can be reconstructed from its retained original and locked profile.
- Blocks, artifacts, and index units are durable in one immutable source manifest rather than scattered tables.
- LightRAG receives one logical document per source revision and preserves Context Engine unit identity.
- A retrieval hit without a verified manifest mapping cannot be shown, cited, or supplied to synthesis.
- LightRAG post-handoff status is not duplicated in Context Engine persistence.
- Original files, parser output, artifacts, binding, and LightRAG index are removed together through retryable deletion ordering.
- Browser clients cannot access source paths, internal parser output, LightRAG IDs, workspace data, or raw artifact storage references.

---

## 10. Required Tests

### Manifest and parser fixtures

- The same representative source concepts normalize consistently through Docling and Reducto.
- Blocks have stable IDs and deterministic order for the same source and locked profile.
- Parser-specific temporary URLs and local paths do not enter the manifest.
- Table, figure, and equation representations preserve safe page/section/artifact associations.
- A parser does not fabricate equation semantics it cannot provide reliably.

### Index-unit builder

- The same manifest/profile produces byte-stable index-unit IDs and texts.
- Structural context, captions, tables, and equations remain attached as configured.
- Oversized source groups split predictably within the locked token budget.
- Every index unit references one or more valid source blocks.

### LightRAG contract

- One source revision becomes one logical LightRAG document lifecycle.
- Every returned usable retrieval hit includes a deterministic source-unit identity.
- Context Engine maps `sourceUnitId` to exactly one current manifest unit without parsing chunk text.
- Handoff retry after an uncertain result cannot duplicate the logical document.
- LightRAG deletion is requested before local source deletion.

### End-to-end

1. Upload → preparation → handoff → LightRAG indexing → ready source view.
2. Docling path and Reducto path.
3. Preparation failure → retry from immutable original.
4. Post-handoff LightRAG failure → pinned upstream retry path.
5. Cancel before and after handoff.
6. Delete while preparing and while indexing.
7. A stale or unmapped LightRAG hit cannot become a citation.
8. Standard users cannot upload, retry, cancel, or delete.

---

## 11. Explicit Non-Goals

Do not add:

- multi-document domain support;
- database tables for pages, sections, blocks, artifacts, index units, citations, parser chunks, entities, relations, or embeddings;
- local vector search, BM25, graph storage, semantic fallback, or source-text fallback retrieval;
- a generic parser plugin platform;
- an index-unit strategy marketplace or per-upload strategy control;
- LLM-generated contextual chunk summaries;
- a duplicate LightRAG pipeline/status database;
- a broad LightRAG fork or a browser-facing LightRAG admin API;
- browser access to runtime URLs, workspace paths, parser output, raw logs, provider details, or source storage;
- a new queue, workflow engine, event bus, or operation subsystem.

---

## Final Boundary Statement

```text
Phase 4 owns:
one source document → one immutable derived source manifest
→ one deterministic set of source-aware index units
→ one logical LightRAG binding → trusted source evidence resolution.

LightRAG owns:
pre-chunked unit indexing → embeddings → vectors / graph → retrieval.

Phase 5 owns:
authorized query execution → consuming mapped evidence → answer synthesis → SSE.
```
