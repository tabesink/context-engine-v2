# Context Engine — Greenfield Document Ingestion Refactor

## Status

**Architecture decision:** approved design target for the greenfield refactor.

**Scope:** Knowledge Domain integration, raw document ownership, parser normalization, artifact storage, index-unit construction, LightRAG handoff, status ownership, query eligibility, retry/cancel/delete, and cleanup.

**Target:** Internal multi-user RAG application with approximately 5–10 concurrent users. Administrators write and manage domains; authenticated users query available domains.

---

# 1. Executive Decision

Context Engine is the canonical owner of the **source document layer**. LightRAG is the canonical owner of the **retrieval index layer**.

```text
Context Engine
  owns raw document files, parser choice, canonical parsed content,
  page/source metadata, tables, figures, images, equations, artifacts,
  source-aware index-unit construction, authorization, domain lifecycle,
  and source navigation.

LightRAG
  owns embeddings, vector storage, knowledge-graph extraction, graph storage,
  hybrid retrieval, and all indexing progress after it accepts a logical document.
```

This is deliberately not a raw-file proxy to LightRAG and not a second RAG system in Context Engine.

The boundary is:

```text
raw source
  → Context Engine parser adapter
  → parser-neutral canonical document
  → Context Engine index-unit builder
  → private LightRAG pre-chunked handoff
  → LightRAG embedding + graph/vector indexing + hybrid retrieval
```

## Why this boundary is chosen

1. Context Engine must retain raw PDFs/documents, images, tables, and source metadata for trustworthy document preview and citation navigation.
2. Reducto and Docling have different native schemas and strengths. A parser-neutral internal model keeps parser choice from leaking into the UI, retrieval adapter, or future chunk strategies.
3. Context Engine needs to experiment with token-based, heading-aware, structure-aware, and later contextual chunk strategies. That requires it to own index-unit boundaries.
4. LightRAG must remain the only semantic retrieval engine. Context Engine does not create embeddings, a vector store, graph entities, graph relationships, or a retrieval fallback.
5. LightRAG status, retry, cancellation, deletion, and document pipeline reporting remain authoritative **after** LightRAG accepts the prepared logical document.

---

# 2. Relationship to the Knowledge Domain Model

This document relies on the current Knowledge Domain decisions. It does not redefine them.

A Knowledge Domain is the bounded unit of knowledge, retrieval scope, runtime isolation, and lifecycle management.

| Domain concern | Decision |
|---|---|
| Domain identity | Stable Context Engine `domainId` |
| Runtime isolation | One private LightRAG runtime and workspace per domain |
| Source scope | Zero or one active primary source document per domain in the current product scope |
| User lifecycle actions | Create, Start, Stop, Delete only |
| Runtime availability | Context Engine derives only `stopped`, `starting`, `available`, `unavailable`, or `deleting` |
| Retrieval eligibility | Domain is running and available; active source revision has completed LightRAG indexing successfully |
| Index settings | Parser and index-unit profile lock after first successful handoff/index completion |
| Browser trust boundary | Browser communicates only with Context Engine, never LightRAG |

Document ingestion must not turn a domain into a generic project, workspace, multi-document library, or arbitrary collection. Those are separate future product decisions.

---

# 3. Ownership and Boundary Matrix

| Concern | Context Engine | LightRAG |
|---|---:|---:|
| User authentication and authorization | Yes | No |
| Domain-to-runtime resolution | Yes | No |
| Runtime create/start/stop/delete | Yes | No |
| Minimal runtime availability probe | Yes, using approved LightRAG health probe | Provides health endpoint |
| Raw original document | Yes | No |
| Parser selection: Docling or Reducto | Yes | No |
| Parser execution and pre-handoff retry/cancel | Yes | No |
| Canonical parsed document model | Yes | No |
| Images, table exports, figure crops, page previews | Yes | No |
| Source locators, page/bounding-box navigation | Yes | No |
| Index-unit strategy and boundaries | Yes | No |
| Index-unit text and source mapping | Yes | Receives stable unit metadata |
| Final chunk embedding | No | Yes |
| Entity and relationship extraction | No | Yes |
| Vector/KV/graph persistence | No | Yes |
| Hybrid, local, global, naive, and mix retrieval | No | Yes |
| Post-handoff indexing status | Mirrors approved payload only | Yes |
| Post-handoff retry/reprocess/cancel | Proxies approved route only | Yes |
| Index deletion | Invokes and verifies cleanup | Deletes index data |
| Source-document/artifact cleanup | Yes | No |
| Browser-facing errors | Classifies/redacts | Never directly browser-facing |

## Non-negotiable rules

- Context Engine must never silently fall back to locally stored text, chunks, embeddings, or artifacts for semantic retrieval.
- LightRAG must never become the canonical owner of raw source files or user-facing source navigation.
- Context Engine must not persist a duplicate copy of LightRAG pipeline state such as its stages, progress, retry counters, or document-status counts.
- LightRAG must not receive raw Docling JSON, raw Reducto JSON, presigned artifact URLs, or parser-specific internal paths as retrieval text.

---

# 4. Canonical Parsed Document Model v1

## Purpose

Both parser adapters normalize into one Context Engine model. This model is source-preserving, parser-neutral, and intentionally narrower than either parser’s native schema.

It is not a full document editor, a general AST platform, a second vector index, or a mirror of all Docling/Reducto fields.

## Four semantic block kinds

```ts
type ContentKind =
  | "text"
  | "table"
  | "figure"
  | "equation";
```

`text`, `table`, `figure`, and `equation` are the only first-class semantic content kinds in v1.

- A **text** block holds readable source text, including headings, paragraphs, lists, captions, headers, footers, code, key-value content, and form controls.
- A **table** block holds normalized table content, normally Markdown or HTML, and may reference a rendered table artifact.
- A **figure** block holds a caption, parser-provided description, or empty string plus an optional image/artifact reference.
- An **equation** block holds a verified parser-classified equation. It may carry LaTeX, MathML, plain text, or an image-only representation.

Pages and sections are not first-class entities. They are source metadata on blocks.

Images are not a separate semantic block kind. They are stored artifacts attached to figures, tables, or equations.

## Canonical data types

```ts
type CanonicalParser = "docling" | "reducto";

type TextRole =
  | "body"
  | "title"
  | "section_heading"
  | "caption"
  | "list_item"
  | "key_value"
  | "code"
  | "header"
  | "footer"
  | "footnote"
  | "form_control"
  | "other";

type ContentFormat =
  | "plain_text"
  | "markdown"
  | "html";

type MathFormat =
  | "latex"
  | "mathml"
  | "plain_text"
  | "image_only";

type BoundingBox = {
  coordinateSpace: "normalized_page";
  left: number;
  top: number;
  width: number;
  height: number;
};

type SourceLocation = {
  pageNumber?: number;
  originalPageNumber?: number;
  boundingBox?: BoundingBox;
  sectionPath: string[];
  blockOrdinal: number;
};

type CanonicalContentBlock = {
  id: string;
  documentId: string;
  revision: number;
  ordinal: number;

  kind: ContentKind;
  role?: TextRole;

  content: string;
  contentFormat: ContentFormat;

  // Present only when kind is "equation" and machine-readable math is available.
  math?: {
    format: MathFormat;
    value?: string;
  };

  // Source metadata, not separate page or section entities.
  location: SourceLocation;

  // Optional association to an image/table/equation crop or preview.
  artifactId?: string;

  // Enables caption-to-figure/table association without a separate section/tree model.
  attachedToBlockId?: string;

  provenance: {
    parser: CanonicalParser;
    parserVersion: string;
    nativeType: string;
    nativeId?: string;
    confidence?: "high" | "low";
  };
};

type SourceArtifact = {
  id: string;
  documentId: string;
  revision: number;

  kind: "figure_image" | "table_render" | "equation_image" | "page_preview";
  storageRef: string;
  contentType: string;
  contentSha256: string;

  location?: SourceLocation;
  attachedToBlockId?: string;
};

type CanonicalParsedDocument = {
  schemaVersion: "canonical-document-v1";

  documentId: string;
  domainId: string;
  revision: number;

  parser: {
    kind: CanonicalParser;
    version: string;
    configurationFingerprint: string;
  };

  source: {
    originalFileRef: string;
    originalFilename: string;
    contentType: string;
    contentSha256: string;
  };

  blocks: CanonicalContentBlock[];
  artifacts: SourceArtifact[];

  // Immutable retained raw provider output for diagnostics/re-normalization only.
  rawParserManifestRef: string;

  createdAt: string;
};
```

## Intentional omissions

Do not introduce first-class `Page`, `Section`, `Image`, `Chunk`, `Entity`, `Relationship`, or `Embedding` persistence models in this slice.

| Candidate model | v1 treatment | Why |
|---|---|---|
| Page | `location.pageNumber` metadata | Original document/PDF is the page authority |
| Section | `location.sectionPath` metadata | Avoid hierarchy tables and tree-maintenance complexity |
| Image | `SourceArtifact` attached to a figure/table/equation block | Binary asset is not a semantic retrieval type |
| Parser chunk | Discard as canonical boundary | Context Engine owns final index-unit construction |
| Semantic chunk | `IndexUnit`, not local retrieval chunk table | Mapping artifact for LightRAG handoff only |
| Entity / relation | LightRAG-owned | Avoid duplicate graph system |
| Embedding | LightRAG-owned | Avoid duplicate vector system |

## Parser normalization rules

### Docling adapter

| Docling native output | Canonical output |
|---|---|
| Paragraph/body text | `kind: "text", role: "body"` |
| Title / section heading | `kind: "text", role: "title"` or `"section_heading"` |
| List item | `kind: "text", role: "list_item"` |
| Caption / footnote | `kind: "text", role: "caption"` or `"footnote"` |
| Header / footer | `kind: "text", role: "header"` or `"footer"` |
| Code | `kind: "text", role: "code"` |
| Key-value item | `kind: "text", role: "key_value"` |
| Table item | `kind: "table"` |
| Picture item | `kind: "figure"` plus optional artifact |
| Equation/formula text item | `kind: "equation"` with math representation where available |

### Reducto adapter

| Reducto native block | Canonical output |
|---|---|
| `Title` | `text/title` |
| `Section Header` | `text/section_heading` |
| `Header`, `Footer` | `text/header`, `text/footer` |
| `Text` | `text/body` |
| `List Item` | `text/list_item` |
| `Key Value` | `text/key_value` |
| `Checkbox` | `text/form_control` |
| `Table` | `table` |
| `Figure` | `figure` plus optional artifact |
| Experimental or future equation output | `equation` only when explicitly classified and safely represented |

Reducto’s documented public block schema should not be assumed to guarantee a dedicated equation block or LaTeX output. Do not invent LaTeX from OCR text. If an equation is not explicitly classified or safely represented, keep it as source text or a figure with an image artifact.

## Canonical model invariants

1. Every canonical block has a stable Context Engine ID and deterministic ordinal within a document revision.
2. Every block retains parser provenance and a source location when supplied by the parser.
3. Every source artifact is attached to a document revision and, where relevant, a block.
4. Parser-native fields do not leak beyond the adapter and retained raw manifest.
5. `content` is source-preserving; it is not parser/vendor embedding text.
6. Reducto `embed` output is not the canonical source representation and is not the default LightRAG handoff text.
7. A parser switch must produce the same canonical schema, not a second app-wide model.

---

# 5. Parser Adapter Boundary

## One interface, two adapters

```ts
type ParseSourceRequest = {
  domainId: string;
  documentId: string;
  revision: number;
  sourceFileRef: string;
  parserProfileId: string;
};

interface ParserAdapter {
  readonly kind: CanonicalParser;

  parse(request: ParseSourceRequest): Promise<CanonicalParsedDocument>;
}

class DoclingParserAdapter implements ParserAdapter {
  readonly kind = "docling" as const;
  // Converts DoclingDocument into CanonicalParsedDocument.
}

class ReductoParserAdapter implements ParserAdapter {
  readonly kind = "reducto" as const;
  // Converts Reducto Parse blocks into CanonicalParsedDocument.
}
```

The application selects exactly one parser profile for a domain revision. Parser profiles are admin-controlled and part of the locked index profile after the first successful index completion.

## Raw parser output retention

Store the native Docling or Reducto response as an immutable raw manifest reference. It is for:

- adapter troubleshooting;
- parser-quality comparison;
- reproducibility;
- one-time re-normalization when the canonical adapter improves.

It is not a UI API contract and not a retrieval input.

## Parse result validation

Before a parsed document is accepted:

- source document hash must match the requested source revision;
- block IDs must be unique;
- block ordinals must be contiguous/deterministic;
- all artifact references must resolve to stored objects;
- all bounding boxes must be valid normalized coordinates when present;
- all content must be free of parser temporary URLs and local file paths;
- title/header/footer content may be retained but can be excluded by the index-unit strategy.

---

# 6. Index Unit Builder

## Purpose

The Index Unit Builder converts canonical blocks into the exact text units that LightRAG will embed and use for entity/relationship extraction.

An index unit is not a second retrieval corpus. It is a durable mapping artifact that preserves the source boundary chosen by Context Engine.

```text
CanonicalParsedDocument
  → IndexUnitBuilder
  → IndexUnit[]
  → one logical-document handoff to LightRAG
```

## Index unit model

```ts
type IndexUnit = {
  id: string;
  documentId: string;
  revision: number;
  ordinal: number;

  // Exact text allowed to enter LightRAG.
  indexText: string;
  tokenCount: number;
  contentSha256: string;

  // Source mapping owned by Context Engine.
  sourceBlockIds: string[];
  sourceLocatorSummary: {
    pageStart?: number;
    pageEnd?: number;
    sectionPath: string[];
    artifactIds: string[];
  };

  strategy: {
    id: "structure_token_v1" | "token_v1" | string;
    version: string;
    configurationFingerprint: string;
  };
};
```

## Initial chunk strategies

Do not build a generic runtime plugin framework.

Implement one `IndexUnitBuilder` with a small server-side registry of approved strategy IDs.

### Production default: `structure_token_v1`

1. Traverse canonical blocks in document order.
2. Ignore furniture such as repeated headers/footers by policy, not by parser-specific behavior.
3. Preserve heading hierarchy by prepending controlled contextual breadcrumbs.
4. Keep tables, figures with captions, and equations atomic where possible.
5. Keep related list items together where practical.
6. Split only an oversized structural group by a token budget.
7. Apply small overlap only when splitting a large text group.
8. Persist exactly which blocks entered each index unit.

### Experimental baseline: `token_v1`

A deterministic fixed-token splitter with configurable overlap, operating on normalized text in document order.

This gives a clean evaluation comparison against `structure_token_v1`.

## Contextual chunking policy

Start with deterministic context only:

```text
Document title
→ heading path
→ optional relevant caption/table title
→ block content
```

Do not add LLM-generated contextual summaries, semantic-boundary models, automatic strategy selection, or per-upload chunk-strategy controls in the first greenfield release.

Those are experiments that require a retrieval evaluation set, cost model, and explicit reindex policy.

## Index profile lock

```ts
type DomainIndexProfile = {
  parser: "docling" | "reducto";
  parserVersion: string;
  parserConfigurationFingerprint: string;

  indexUnitStrategyId: string;
  indexUnitStrategyVersion: string;
  maxTokens: number;
  overlapTokens: number;

  embeddingProfileId: string;
  lightragImageDigest: string;
};
```

Once a domain has a successfully indexed source revision, the profile is locked.

Changing parser, parser configuration, index-unit strategy, token limits, overlap, embedding model, or LightRAG compatibility contract requires an explicit reindex/replacement lifecycle. Do not mix profiles inside one active domain index.

---

# 7. LightRAG Pre-Chunked Handoff

## Required outcome

Context Engine must hand LightRAG one **logical source document** containing exact pre-built index-unit boundaries.

LightRAG must:

- avoid token-based re-chunking across those boundaries;
- keep one upstream logical document/tracking lifecycle for the domain document;
- create embeddings and graph/vector records from the supplied unit text;
- preserve enough stable identity to map retrieved chunks back to Context Engine index units;
- retain its existing post-handoff indexing, retry, cancellation, status, and deletion behavior.

## Do not use the wrong workaround

Do not send every index unit as a separate ordinary LightRAG document through `/documents/texts`.

That would make each source document become many upstream documents and complicate document status, duplicate detection, retry, cancellation, and deletion.

## Recommended minimal compatibility patch

Use the smallest pinned LightRAG patch that exposes its existing Python insertion capability through the private HTTP boundary:

1. Add `split_by_character` and `split_by_character_only` to the private text-ingestion request DTO.
2. Pass them through to the existing LightRAG insertion API.
3. Context Engine serializes its index units with a collision-resistant internal separator.
4. Set `split_by_character_only: true` so LightRAG preserves Context Engine boundaries exactly.
5. Use one stable logical `sourceKey` for the whole Context Engine document revision.
6. Verify that returned/retrieved LightRAG chunk identities can be mapped deterministically to Context Engine `IndexUnit.id` values.

At the time of this plan, an upstream issue reports that LightRAG’s Python API supports `split_by_character` and `split_by_character_only`, while its HTTP `/documents/text` and `/documents/texts` schemas do not expose them. This must be verified against the exact pinned LightRAG commit before implementation.

## Mapping gate

The compatibility patch is acceptable only if the following integration test passes:

```text
Context Engine IndexUnit.id
  → exact serialized boundary
  → one LightRAG indexed chunk
  → LightRAG retrieval metadata/chunk identity
  → deterministic Context Engine IndexUnit mapping
```

If the pinned LightRAG build cannot preserve this mapping without adding source identifiers to retrieval text, do **not** hide opaque IDs in `indexText`.

Instead, make one narrow internal extension that persists an opaque `source_unit_id` metadata field beside the indexed chunk and returns it in structured retrieval output. This is the only justified escalation from the separator patch.

Do not create a broad fork, a new public LightRAG administration API, or a second ingestion engine.

## Private handoff request concept

```ts
type PreChunkedDocumentHandoff = {
  logicalDocumentKey: string; // ce://domain/{domainId}/document/{documentId}/revision/{revision}
  sourceName: string;
  separator: string;
  splitByCharacterOnly: true;

  serializedIndexText: string;

  unitManifest: Array<{
    indexUnitId: string;
    contentSha256: string;
    ordinal: number;
  }>;
};
```

`unitManifest` is Context Engine-side mapping information. It is not injected into embedding text.

## LightRAG binding record

```ts
type LightRAGIndexBinding = {
  id: string;
  domainId: string;
  documentId: string;
  revision: number;

  logicalDocumentKey: string;
  lightragDocumentId: string | null;
  latestLightragTrackId: string | null;

  handoffAcceptedAt: string | null;
  indexProfileFingerprint: string;
  deletedAt: string | null;
};
```

The binding stores identifiers and immutable handoff facts only. It must not store a shadow copy of LightRAG progress/status values.

---

# 8. Ingestion Flow and Status Ownership

## One deliberate pre-handoff exception

Because Context Engine owns parsing and index-unit construction, it must report a small amount of source-preparation activity before LightRAG accepts the logical document.

This is not a duplicate LightRAG ingestion state machine.

Use the existing generic Context Engine background operation mechanism, scoped to source preparation only:

```ts
type SourcePreparationPhase =
  | "parsing"
  | "normalizing"
  | "building_index_units"
  | "handing_off";
```

The UI wording should remain simple:

- Preparing document
- Reading document structure
- Preparing knowledge-base content

Do not expose more granular parser internals to users by default.

## Processing view contract

```ts
type DocumentProcessingView =
  | {
      owner: "context_engine";
      label: "Preparing document";
      phase: SourcePreparationPhase;
    }
  | {
      owner: "lightrag";
      data: unknown; // pinned LightRAG native response in minimal CE wrapper
    };
```

After LightRAG accepts the handoff, Context Engine forwards approved LightRAG payloads without renaming, collapsing, or reclassifying LightRAG pipeline states.

## Flow

```mermaid
sequenceDiagram
    participant A as Admin
    participant UI as Context Engine UI
    participant API as Context Engine API
    participant W as Source Preparation Worker
    participant P as Docling / Reducto
    participant S as Source + Artifact Storage
    participant LR as Private LightRAG

    A->>UI: Upload primary source document
    UI->>API: POST domain source document
    API->>API: Require admin; validate domain; enforce one-source rule
    API->>S: Store immutable original file
    API-->>UI: Preparing document

    API->>W: Start source preparation operation
    W->>P: Parse source
    P-->>W: Native parser response
    W->>S: Store raw parser manifest and artifacts
    W->>W: Normalize to canonical document
    W->>W: Build IndexUnit[]
    W->>LR: Pre-chunked logical document handoff
    LR-->>W: LightRAG accepted response + tracking ID
    W->>API: Persist LightRAG index binding
    API-->>UI: LightRAG-backed processing view

    UI->>API: Poll document status while dialog is open
    API->>LR: Approved status / pipeline / track-status request
    LR-->>API: Native response
    API-->>UI: Minimal wrapper around native response
```

## Status and action ownership

| Time window | Status source | Retry/cancel source | What Context Engine stores |
|---|---|---|---|
| Before LightRAG handoff | Context Engine generic source-preparation operation | Context Engine | Generic operation identity and source-preparation phase only |
| After LightRAG acceptance | LightRAG | LightRAG, proxied by Context Engine | LightRAG document/track IDs and immutable binding facts only |
| Source/artifact cleanup after deletion | Context Engine generic cleanup operation | Context Engine | Generic audit/operation outcome only |

## API surface

### Context Engine-owned source preparation

```http
POST /admin/domains/{domainId}/source-document
GET  /admin/domains/{domainId}/source-document/preparation
POST /admin/domains/{domainId}/source-document/preparation/cancel
POST /admin/domains/{domainId}/source-document/preparation/retry
```

### Domain-scoped LightRAG document proxy after handoff

```http
GET    /domains/{domainId}/documents
GET    /domains/{domainId}/documents/status-counts
GET    /domains/{domainId}/documents/pipeline-status
GET    /admin/domains/{domainId}/source-document/track-status
POST   /admin/domains/{domainId}/source-document/retry-index
POST   /admin/domains/{domainId}/documents/cancel-pipeline
DELETE /admin/domains/{domainId}/source-document
```

The exact LightRAG route names and payloads must be generated from the pinned upstream OpenAPI/route definitions. Context Engine should preserve approved upstream response bodies in a small envelope:

```ts
type DomainLightRAGResponse<T> = {
  domainId: string;
  source: "lightrag";
  retrievedAt: string;
  data: T;
};
```

The browser uses only Context Engine `domainId` and Context Engine `documentId`; it never provides raw LightRAG track IDs as authorization keys.

---

# 9. Retry, Cancel, Delete, and Cleanup

## Retry

| Failure point | Owner | Retry behavior |
|---|---|---|
| Raw file validation fails | Context Engine | Reject; new corrected upload required |
| Parser fails before handoff | Context Engine | Retry source preparation from retained immutable original |
| Canonical-model validation fails | Context Engine | Retry after adapter/configuration correction; do not hand off partial data |
| Index-unit build fails | Context Engine | Retry source preparation deterministically from canonical model |
| LightRAG handoff uncertain/fails | Context Engine resolves binding/idempotency first | Do not blindly insert twice |
| LightRAG indexing fails after acceptance | LightRAG | Proxy its retry/reprocess action using stored binding |

## Cancel

| Time window | Action |
|---|---|
| During source preparation | Context Engine cancels its generic preparation operation and removes temporary artifacts only; retained raw source remains available for retry unless user deletes it |
| After LightRAG handoff | Context Engine proxies LightRAG cancellation exactly; because current scope is one source document per domain, pipeline-level cancellation may be represented as the document action |

Revisit pipeline-level cancellation before the domain model supports multiple simultaneous source documents.

## Delete

Document deletion is a Context Engine-coordinated cleanup action, not a LightRAG document-processing state.

```text
1. Require administrator authorization.
2. Fence new source preparation, re-handoff, and index retry actions.
3. Cancel any active Context Engine source-preparation operation.
4. If an accepted LightRAG binding exists, invoke LightRAG document/index deletion.
5. Verify or reconcile LightRAG deletion result.
6. Remove Context Engine index-unit records, canonical blocks, raw parser manifest,
   retained artifacts, original source file, and binding record.
7. Write one generic admin audit/operation event.
```

If LightRAG deletion fails, retain Context Engine source data and binding so the administrator can retry safely.

If LightRAG deletion succeeds but local cleanup fails, do not recreate the LightRAG index. Retain only the generic cleanup operation/audit record and retry local cleanup.

## Artifact ownership cleanup matrix

| Artifact | Canonical owner | Delete trigger |
|---|---|---|
| Domain registry/runtime configuration | Context Engine | Domain delete completes |
| Original source file | Context Engine | Source document delete succeeds |
| Raw parser manifest | Context Engine | Source document delete succeeds |
| Canonical block/index-unit mapping | Context Engine | Source document delete succeeds |
| Images/table renders/equation crops/page previews | Context Engine | Source document delete succeeds |
| LightRAG logical document, chunks, vectors, KG data | LightRAG | Context Engine invokes private delete action |
| LightRAG index binding | Context Engine | Both upstream and local cleanup complete |
| Generic operation/audit record | Context Engine | Retained per audit/retention policy |

Archive and permanent deletion must remain explicit product decisions. Never present archive as permanent deletion.

---

# 10. Query Eligibility and Evidence Navigation

Before calling LightRAG retrieval, Context Engine verifies:

```text
1. User is authenticated and allowed to query the domain.
2. Domain lifecycle is running.
3. Domain availability is available.
4. The active source revision has a trusted LightRAG index binding.
5. LightRAG reports the logical document as ready/indexed.
```

Return only host-level query availability failures:

```ts
type QueryAvailabilityFailure =
  | "domain_stopped"
  | "domain_starting"
  | "domain_unavailable"
  | "domain_deleting"
  | "document_preparing"
  | "document_not_ready";
```

## Evidence mapping

LightRAG retrieval returns chunk evidence. Context Engine maps it:

```text
LightRAG chunk identity
  → LightRAG index binding
  → Context Engine IndexUnit
  → Canonical block IDs
  → page / bbox / section path / artifact IDs
  → authorized source preview
```

The user-facing citation opens Context Engine’s authorized document viewer, never a raw LightRAG path, object-store URL, parser URL, or filesystem path.

No local vector search or fallback retrieval is permitted.

---

# 11. Persistence Model

This is the smallest recommended persistence footprint.

```text
knowledge_domain
  - domain identity, lifecycle, trusted runtime identity, locked index profile

source_document
  - one active source document per domain
  - original file reference, content hash, revision, parser profile reference

source_artifact
  - binary artifacts and their source locations

canonical_document_manifest
  - immutable normalized parser output reference/version

index_unit
  - exact LightRAG handoff text, source-block mapping, strategy/profile fingerprint

lightrag_index_binding
  - logical document key, LightRAG document ID, track ID, handoff facts

generic_operation / audit_event
  - source preparation, domain lifecycle, local cleanup actions only
```

Do not persist:

```text
local embeddings
local vector index
local graph entity/relation model
LightRAG progress/status mirror table
LightRAG retry counter mirror table
LightRAG document-status count mirror table
separate Context Engine semantic retrieval chunks
```

---

# 12. Delivery Slices

## Slice A — Domain and Source Foundation

Deliver:

- one-source-document-per-domain constraint;
- retained raw source file storage;
- `source_document` and artifact references;
- parser profile in the domain index profile;
- domain lifecycle and availability boundary already defined by the Knowledge Domain plan.

Acceptance criteria:

- a domain accepts only one active source document;
- browser never submits LightRAG endpoint, workspace, or credentials;
- original source has immutable hash and revision;
- no source is queryable until a binding reports successful LightRAG indexing.

## Slice B — Canonical Parser Layer

Deliver:

- `CanonicalParsedDocument v1`;
- Docling and Reducto adapters;
- artifact persistence;
- raw native manifest retention;
- parser contract fixtures.

Acceptance criteria:

- identical fixture concepts normalize to the same canonical kinds/metadata regardless of parser;
- parser native types do not reach UI/retrieval code;
- text, tables, figures, equations, page location, heading path, artifacts, and provenance survive normalization;
- equation output is never fabricated when a parser does not provide a trustworthy equation representation.

## Slice C — Index Unit Builder

Deliver:

- `structure_token_v1`;
- `token_v1` baseline;
- durable index-unit/source-block mappings;
- locked index profile fingerprint;
- deterministic token accounting and content hashes.

Acceptance criteria:

- no units cross source-document revisions;
- tables, figures with captions, and equations remain atomic where configured;
- output is deterministic for the same canonical document/profile;
- changing parser or strategy forces an explicit reindex/replacement decision.

## Slice D — LightRAG Pre-Chunked Handoff

Deliver:

- private LightRAG compatibility patch or pin-supported equivalent;
- separator-only ingestion semantics;
- stable logical document key;
- exact boundary preservation test;
- LightRAG index binding.

Acceptance criteria:

- LightRAG does not double-chunk prepared units;
- one Context Engine source revision remains one LightRAG logical document;
- index-unit-to-retrieval-chunk mapping is deterministic;
- retry after uncertain handoff cannot create duplicate logical documents/graphs;
- browser has no LightRAG credentials or direct route access.

## Slice E — UI, Status, and Operations

Deliver:

- minimal pre-handoff “Preparing document” UI;
- LightRAG-native post-handoff upload/progress/status payload rendering;
- retry/cancel controls routed to the correct owner;
- reopenable processing dialog;
- source viewer/citation navigation;
- generic admin cleanup diagnostics.

Acceptance criteria:

- after handoff, Context Engine does not reinterpret LightRAG status enums;
- a failed LightRAG index is displayed using the pinned LightRAG semantics;
- a failed local parser operation is clearly shown as source preparation, not LightRAG processing;
- standard users receive safe status and no raw diagnostics; admin receives correlation IDs and safe operator detail.

## Slice F — Query Guard and Legacy Removal

Deliver:

- query guard based on lifecycle, availability, and LightRAG document readiness;
- removal of local semantic retrieval fallback;
- retirement of duplicate LightRAG ingestion job/poller/status models;
- greenfield re-ingestion path for existing source documents.

Acceptance criteria:

- deleted, cancelled, stale, or unready source revisions cannot be queried;
- Context Engine never relies on stale local index-status fields;
- only LightRAG performs semantic retrieval;
- existing v1 data is re-ingested from retained original files rather than migrated as legacy chunks/graphs.

---

# 13. Test Plan

## Canonical model and parser adapters

- Snapshot fixtures for the same representative PDF processed through Docling and Reducto.
- Assertions for mapping titles, headings, body text, lists, key-values, headers/footers, tables, figures, artifacts, and equations.
- Validation that parser-specific temporary URLs and internal paths do not enter canonical content.
- Validation that parser content confidence/provenance remains metadata only.

## Index-unit builder

- Determinism: same document/profile produces byte-for-byte equivalent units.
- Structure preservation: captions attach to figures/tables; equations remain atomic; tables do not split unexpectedly.
- Token boundary tests for long sections and large tables.
- Source navigation: every unit maps to at least one canonical block and valid source location.

## LightRAG contract tests

- Prepared units are not re-split across expected boundaries.
- One logical source document produces one upstream document lifecycle.
- Retrieval evidence maps back to a Context Engine index unit without parsing content text heuristically.
- Retry/reprocess does not create duplicate upstream document/graph content.
- Delete removes the logical LightRAG document before Context Engine local source cleanup.

## End-to-end

1. Upload → Context Engine preparation → LightRAG indexing → query → citation opens precise source location.
2. Docling parser path.
3. Reducto parser path.
4. Parser failure → source-preparation retry.
5. LightRAG failure → native LightRAG retry.
6. Cancel before handoff.
7. Cancel after handoff.
8. Delete while preparing.
9. Delete while LightRAG indexing.
10. Runtime restart and status recovery.
11. Authorization: standard users cannot upload/retry/cancel/delete; browser cannot alter domain/document IDs to access another runtime.

---

# 14. Explicit Non-Goals

Do not add in this refactor:

- a generic parser plugin marketplace/framework;
- parser-specific tables throughout the app;
- a first-class page/section tree database;
- a first-class image semantic type;
- local embeddings, vectors, graph entities, graph relations, or semantic retrieval fallback;
- a duplicate LightRAG pipeline status/state table;
- a second queue for post-handoff LightRAG work;
- broad LightRAG source fork or public custom administration API;
- browser-to-LightRAG networking;
- LLM-generated contextual summaries in v1;
- automatic chunk-strategy selection;
- per-upload chunk-strategy UI controls;
- multi-document domain support;
- repair, recreate, regenerate, purge, or automated destructive remediation actions.

---

# 15. Final Architecture Statement

```text
Context Engine owns the source of truth for documents:
raw file → parser-neutral canonical blocks/artifacts → source-aware index units.

LightRAG owns the source of truth for retrieval:
pre-chunked unit ingestion → embeddings → graph/vector persistence → hybrid retrieval.

The one narrow integration contract preserves exact index-unit boundaries,
keeps one logical LightRAG document lifecycle, and maps retrieved evidence
back to a source block without duplicating either system’s responsibilities.
```

---

# Appendix — External Constraints to Verify Against the Pinned Versions

1. **Docling:** its unified `DoclingDocument` model represents text, tables, pictures, key-value items, hierarchy, layout, and provenance. Text includes paragraph, section heading, and equation-like content.
2. **Reducto:** its Parse response exposes atomic blocks with documented `Title`, `Section Header`, `Header`, `Footer`, `Text`, `Table`, `Figure`, `Key Value`, `List Item`, and `Checkbox` types, plus bounding boxes and confidence. Its blocks should be used as parser input, not accepted as Context Engine’s final chunk boundaries.
3. **Reducto:** its `content` is source-oriented and `embed` can include table/figure summaries for embedding. Context Engine uses canonical source blocks and its own Index Unit Builder; it does not treat `embed` as the canonical source content.
4. **LightRAG:** current upstream documentation describes its embedding/vector/graph ownership and warns that embedding changes require re-embedding. Pin the exact image/commit and verify the pre-chunked HTTP handoff contract using integration tests.
5. **LightRAG:** an open upstream issue dated April 2026 reports that `split_by_character` and `split_by_character_only` are supported by its Python insert API but not exposed by HTTP document endpoints. Treat this as a compatibility gate, not an assumed permanent upstream limitation.
