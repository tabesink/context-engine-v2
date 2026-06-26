# Context Engine — Greenfield Knowledge Domain Refactor

**Status:** Boundary-slice implementation plan  
**Scope:** Knowledge-domain aggregate, private LightRAG runtime binding, lifecycle, availability, storage-root convention, permissions, and cross-slice contracts  
**Out of scope:** Parser adapters, canonical parsed-document schema, artifacts, index units, ingestion-progress UI, LightRAG pre-chunked handoff, and document cleanup details. Those belong to the Document Ingestion refactor slice.

---

## 1. Decision Summary

A **Knowledge Domain** is the primary bounded unit of:

- retrieval scope;
- private LightRAG runtime isolation;
- domain lifecycle;
- locked index-profile identity;
- source-document ownership boundary;
- operational cleanup boundary.

A domain is **not** a generic workspace, project, folder, collection, tenant container, or multi-document library.

The current product supports **zero or one active primary SourceDocument per domain**. The source-document model and its ingestion lifecycle are defined in the separate Document Ingestion slice.

```mermaid
flowchart LR
    U[User / Admin Browser] --> CE[Context Engine API]

    CE --> REG[Knowledge Domain Registry]
    REG --> RT[Private LightRAG Runtime]
    RT --> IDX[LightRAG Vector + KG Index]

    CE --> SRC[Source Document Slice]
    SRC --> PREP[Parser + Index Unit Preparation]
    PREP --> RT

    CE --> Q[Query Guard]
    Q --> RT
```

### Boundary ownership

| Concern | Owner |
|---|---|
| Authentication, authorization, and domain access | Context Engine |
| Domain ID, name, lifecycle, and registry | Context Engine |
| Private runtime resolution and service credential | Context Engine |
| Runtime start, stop, and delete | Context Engine |
| Bounded LightRAG health reachability probe | Context Engine |
| Index profile identity and lock boundary | Context Engine |
| Raw files, parsing, artifacts, source structure, index units | Document Ingestion slice |
| Embeddings, vectors, graph, retrieval, and post-handoff index pipeline | LightRAG |
| Browser-to-LightRAG calls | Prohibited |

The browser never receives a LightRAG URL, workspace, service credential, container identity, or host path.

---

## 2. Domain Invariants

1. A domain has one stable Context Engine identifier.
2. A domain resolves to one trusted private LightRAG runtime.
3. Each runtime has one stable logical LightRAG workspace and one stable host storage root.
4. The runtime binding is server-side only; it is never supplied or selected by the browser.
5. A domain has zero or one active primary `SourceDocument`. The database constraint belongs to the Document Ingestion slice.
6. Only administrators can create, start, stop, or delete a domain.
7. A normal user may only see or query domains authorized by Context Engine policy.
8. A domain’s index profile is selected at creation and becomes locked after the first successful end-to-end index completion.
9. Changing parser, segmentation strategy, contextualization, embedding configuration, pinned LightRAG image, or pre-chunk adapter version after lock is not an ordinary settings edit. It requires a future explicit reindex/domain-version decision.
10. A lifecycle failure is recorded on an operation record; it is **not** a permanent additional domain lifecycle state.

---

## 3. Public Lifecycle

The domain lifecycle stays intentionally small.

```ts
type DomainLifecycle =
  | "stopped"
  | "starting"
  | "running"
  | "deleting";
```

Supported administrator actions:

```text
Create → Start → Stop → Delete
```

Do not expose repair, recreate, regenerate, purge, rebuild, reset, or automatic self-healing actions.

### Lifecycle behavior

| Action | Context Engine responsibility | Result on failure |
|---|---|---|
| Create | Reserve the domain ID, runtime identity, workspace, storage root, and initial index profile. Create the domain in `stopped`. | Do not create a partially usable domain; record failed create operation and clean partial local runtime files. |
| Start | Generate/reconcile required non-secret runtime configuration, start the private LightRAG runtime, and perform a bounded health probe. | Return lifecycle to `stopped`; record `start_failed` on the lifecycle operation. |
| Stop | Stop the private runtime and mark the domain `stopped`. | Keep lifecycle `running` if runtime stop cannot be confirmed; record failed operation. |
| Delete | Fence new domain actions; delegate source/index cleanup to the Document Ingestion slice; stop/remove runtime; delete local runtime files and registry record last. | Keep lifecycle `deleting`; retain the operation record for a safe administrative retry. |

A start operation may prepare runtime artifacts internally. Those are implementation details of **Start**, not separate user-facing actions.

---

## 4. Runtime Binding and Storage Convention

### 4.1 Separate logical workspace from on-disk path

Do not treat LightRAG’s logical `workspace` and a host filesystem path as the same field.

| Concept | Definition | Example |
|---|---|---|
| `runtimeKey` | Stable Context Engine runtime identity. | Domain UUID |
| `workspaceKey` | Logical LightRAG storage namespace. | `domain_<domain-id>` |
| `serviceName` | Private Docker service identity, derived from runtime key. | `lightrag_domain_<short-id>` |
| `storageRoot` | Host bind-mount directory for this runtime’s persistent LightRAG data. | `.data/lightrag/<domain-id>/storage` |
| `runtimeRoot` | Domain-specific host directory for generated runtime state. | `.data/lightrag/<domain-id>` |

Use a deterministic host layout:

```text
.data/
  lightrag/
    <domain-id>/
      storage/          # persistent LightRAG data; mounted into this runtime only
      generated/        # generated non-secret Compose/config material
      logs/             # optional retained, redacted domain diagnostics
```

The wider Context Engine document/artifact directory is defined in the Document Ingestion slice and should not be merged into LightRAG’s persistent store.

### 4.2 Secret rule

Do not write provider/API secrets into `.data/lightrag/<domain-id>/generated/` or logs.

Store a server-side secret reference in the registry/configuration system and inject the actual value at runtime through the deployment mechanism. Generated domain configuration may contain non-secret identifiers, model/profile IDs, workspace, service name, and storage mount locations only.

### 4.3 Minimal runtime binding

```ts
type DomainRuntimeBinding = {
  domainId: string;                  // PK + FK to KnowledgeDomain

  runtimeKey: string;                // stable, non-browser identity
  workspaceKey: string;              // logical LightRAG namespace
  serviceName: string;               // deterministic private Docker service name
  storageRootRelativePath: string;   // e.g. lightrag/<domain-id>/storage
  credentialRef: string;             // secret reference, never the raw secret

  lightragImageDigest: string;       // pinned image/digest
  adapterVersion: string;            // pinned pre-chunk ingestion overlay version

  createdAt: string;
  updatedAt: string;
};
```

Required constraints:

```text
UNIQUE(runtime_key)
UNIQUE(workspace_key)
UNIQUE(service_name)
UNIQUE(storage_root_relative_path)
```

Do not persist a browser-facing base URL. The private internal URL is derived server-side from the trusted service binding.

---

## 5. Knowledge Domain Model

Keep the domain model small. Runtime details may live in a one-to-one `DomainRuntimeBinding` record or an equivalent server-side domain manifest; do not spread them into browser DTOs.

```ts
type KnowledgeDomain = {
  id: string;
  name: string;
  slug: string;

  lifecycle: DomainLifecycle;

  indexProfileId: string;
  indexProfileFingerprint: string;
  indexProfileLockedAt: string | null;

  createdAt: string;
  createdByUserId: string;
  updatedAt: string;
};
```

Required constraints:

```text
UNIQUE(slug)
```

### Index profile boundary

`KnowledgeDomain` owns the **reference and lock boundary** only.

The full profile fields—parser, parser version, index-unit strategy, token limit, overlap, deterministic contextual header policy, embedding configuration, LightRAG image digest, and adapter version—belong to the Document Ingestion / Indexing slice.

The profile must be immutable once `indexProfileLockedAt` is set.

---

## 6. Lifecycle Operation Record

Use one small durable operation record to explain failures and support safe retry. It is not a second lifecycle state machine and not a new workflow platform.

```ts
type DomainLifecycleOperation = {
  id: string;
  domainId: string;

  action: "create" | "start" | "stop" | "delete";
  status: "running" | "succeeded" | "failed";

  initiatedByUserId: string;
  startedAt: string;
  completedAt: string | null;

  errorCode?: "runtime_start_failed" | "runtime_stop_failed" | "delete_cleanup_failed";
  correlationId?: string;
};
```

Rules:

- `KnowledgeDomain.lifecycle` answers the current intended lifecycle condition.
- `DomainLifecycleOperation` answers what happened during the latest or historical action.
- Do not add `failed` to `DomainLifecycle`.
- Do not put raw Docker logs, exception text, secret values, paths, or provider bodies in `errorCode`.

---

## 7. Runtime Availability

Context Engine derives only a minimal runtime reachability signal.

```ts
type DomainAvailability =
  | "stopped"
  | "starting"
  | "available"
  | "unavailable"
  | "deleting";

type DomainAvailabilityResponse = {
  domainId: string;
  availability: DomainAvailability;
  checkedAt: string | null;
};
```

It answers only:

> Can Context Engine safely contact the private LightRAG runtime for this domain right now?

It does **not** claim that a source document is indexed and queryable. Document readiness remains the responsibility of the separate Document Ingestion and query-eligibility slices.

### Derivation

| Domain condition | Availability |
|---|---|
| Lifecycle `stopped` | `stopped` |
| Lifecycle `starting` | `starting` |
| Lifecycle `deleting` | `deleting` |
| Lifecycle `running` + bounded private LightRAG health probe succeeds | `available` |
| Lifecycle `running` + health probe fails or times out | `unavailable` |

Do not expose public `healthy`, `degraded`, `failed`, `unknown`, or `processing` runtime states.

A container merely being alive is insufficient; `available` requires the approved private LightRAG health probe to succeed.

### Refresh behavior

- `starting`, `unavailable`, and `deleting` may be refreshed by the existing Context Engine lifecycle/polling path.
- `running`/`available` may be refreshed on demand or at a low frequency.
- Browser pages poll Context Engine, never LightRAG.
- The availability cache must be keyed by `domainId` and must not fan out several identical probes for several concurrent viewers.
- A health-probe timeout produces `unavailable`, not a guessed healthy state.

---

## 8. Domain Routes and Authorization

### Public/read routes

```http
GET /domains
GET /domains/{domainId}
GET /domains/{domainId}/availability
```

A user may only receive domains authorized by Context Engine’s domain access policy. The availability payload contains no runtime URL, Docker status, secret reference, host path, raw health payload, or log content.

### Administrator routes

```http
POST   /admin/domains
POST   /admin/domains/{domainId}/start
POST   /admin/domains/{domainId}/stop
DELETE /admin/domains/{domainId}
```

All lifecycle routes require a server-side admin dependency. UI hiding alone is not authorization.

### Create request

```ts
type CreateDomainRequest = {
  name: string;
  slug?: string;

  // Identifies an admin-selected creation-time index profile.
  // The full profile is defined in the Document Ingestion slice.
  indexProfileId: string;
};
```

The browser cannot supply:

```text
runtimeKey
workspaceKey
serviceName
storageRoot
internal base URL
Docker Compose service configuration
credentialRef
provider secret
image digest
```

Context Engine derives or resolves these server-side.

---

## 9. Cross-Slice Contracts

This slice deliberately defines references, not the detailed implementation of adjacent slices.

### Document Ingestion slice consumes

```text
KnowledgeDomain.id
DomainRuntimeBinding
DomainIndexProfile reference/fingerprint/lock state
Domain lifecycle and availability
One-active-primary-document policy
```

### Document Ingestion slice provides back

```text
A current SourceDocument binding for the domain
Source-preparation completion state
LightRAG logical-document binding and readiness
Cross-system document deletion completion
```

### Query slice consumes

```text
Authorized KnowledgeDomain
DomainLifecycle = running
DomainAvailability = available
Current SourceDocument is ready
Bound LightRAG logical document is ready
```

The query slice, not this domain slice, combines runtime availability and document readiness into a final query eligibility result.

### Domain delete orchestration

The Domain Lifecycle service owns the outer delete action. It invokes the later Document Ingestion cleanup contract before removing the runtime binding and domain record.

```text
Domain delete
  → lifecycle = deleting
  → block new domain actions
  → Document Ingestion slice removes source/index state
  → stop/remove private LightRAG runtime
  → remove runtime files
  → remove registry/domain record last
```

This is one lifecycle operation; it does not create a second document-processing pipeline.

---

## 10. Knowledge Domain Delivery Slice

### Deliver

- `KnowledgeDomain` model and repository;
- `DomainRuntimeBinding` or equivalent private runtime manifest;
- deterministic domain runtime directory convention;
- create/start/stop/delete lifecycle service;
- append-only `DomainLifecycleOperation` record;
- private runtime start/stop adapter;
- bounded LightRAG health probe;
- `DomainAvailability` endpoint;
- server-side admin authorization;
- domain access filtering for standard users;
- index-profile reference and lock boundary only.

### Acceptance criteria

- One domain maps to exactly one private runtime, workspace, service name, and storage root.
- Browser input cannot influence runtime endpoint, workspace, Docker service, storage path, secret reference, or image identity.
- `Create`, `Start`, `Stop`, and `Delete` are the only public lifecycle actions.
- Failed start returns the domain to `stopped` and produces a safe failed lifecycle operation record.
- `available` means an approved private LightRAG health probe succeeded; it is not container liveness.
- Domain runtime files are isolated under `.data/lightrag/<domain-id>/`.
- Raw provider secrets do not exist in generated runtime files or logs.
- A domain cannot be deleted while normal query/upload actions remain accepted.
- The domain slice contains no parser, artifact, block, chunk, index-unit, LightRAG pipeline-stage, or document-status model.

---

## 11. Required Tests

### Unit

- Deterministic runtime key, workspace key, service name, and storage-root derivation.
- Create request rejects browser-provided runtime/configuration fields.
- Lifecycle transition validation.
- Start failure returns lifecycle to `stopped`.
- Availability derivation from lifecycle and health probe result.
- Safe lifecycle error-code mapping.
- Index-profile lock boundary enforcement.

### Integration

- Start creates the expected private runtime configuration without writing secret values to disk.
- Health probe timeout returns `unavailable`.
- Stop removes runtime availability and does not delete source/index data.
- Delete fences actions, invokes the document-cleanup contract, then removes runtime files/registry.
- Standard user cannot call lifecycle routes.
- User can see only allowed domain availability records.

### End-to-end

1. Create → stopped → start → available → stop → stopped.
2. Start failure → stopped with a failed operation record.
3. Running runtime becomes unreachable → unavailable → recovers to available.
4. Domain delete blocks query/upload, waits for document cleanup, then removes runtime and registry.
5. Multiple users viewing one domain do not cause duplicate concurrent health probes.
6. Browser attempts to submit runtime URL/workspace/credential fields are rejected or ignored server-side.

---

## 12. Explicit Non-Goals

Do not add in this domain slice:

- parser adapters;
- canonical document manifests;
- pages, sections, content blocks, tables, figures, equations, images, or source locators;
- artifact storage;
- index-unit construction/chunking strategy;
- local semantic chunks, local vector search, or graph storage;
- LightRAG ingestion status mirrors;
- browser-to-LightRAG access;
- raw runtime log streaming;
- a new queue, workflow engine, event bus, monitoring service, or auto-remediation system;
- multi-document domain support;
- reindex/rebuild/repair/recreate/purge actions.

---

## Final Boundary Statement

```text
The Knowledge Domain slice owns:
domain identity → runtime binding → lifecycle → availability → index-profile lock boundary.

The Document Ingestion slice owns:
source document → parser → canonical structure → artifacts → index units → LightRAG handoff.

LightRAG owns:
embeddings → vectors/KG → post-handoff indexing pipeline → retrieval.
```
