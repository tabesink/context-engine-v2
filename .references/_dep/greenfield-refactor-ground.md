# Context Engine — Greenfield Refactor Ground Truth

## Purpose and instruction priority

You are refactoring **Context Engine**, a small internal multi-user RAG application for approximately **5–10 concurrent users**.

This document is the product and architecture ground truth. It defines the behavior, boundaries, and operating model that must be preserved during a greenfield refactor.

When reviewing reference architectures, repositories, articles, or framework examples, use this precedence order:

1. This Context Engine ground truth
2. Verified current Context Engine behavior and approved product decisions
3. Existing API/UI/data contracts that must remain compatible during migration
4. Reference architectures and external examples
5. Framework conventions and personal implementation preferences

Reference applications may supply implementation patterns, but they must **not** introduce product drift, unnecessary platform scope, or new abstractions that Context Engine does not need.

When a reference design conflicts with this document, preserve Context Engine’s contract and explicitly flag the conflict. Do not silently adopt the external design.

---

## 1. Product definition

Context Engine is a **trusted shared-workspace knowledge system**.

Its purpose is to let authenticated users ask grounded questions against administrator-curated knowledge domains and receive:

* a synthesized answer when generation succeeds;
* structured, traceable source evidence for every answer;
* an evidence-only response when retrieval succeeds but synthesis cannot safely complete;
* source navigation that lets users inspect the originating document, page, section, chunk, figure, or table where available.

It is not intended to become:

* a general-purpose autonomous agent platform;
* a multi-tenant SaaS product;
* a personal/private document vault;
* a generic document-management system;
* a multi-agent orchestration platform;
* an unrestricted web-browsing or tool-execution assistant.

The product should remain lean, reliable, explainable, and easy for a small team to operate.

---

## 2. Users and permission model

### Standard users

Standard authenticated users may:

* view available knowledge domains;
* submit questions against active domains;
* inspect retrieved evidence and navigate to source material;
* view session-scoped accumulated context from their current chat interaction.

Standard users may not:

* upload, retry, cancel, or delete documents;
* create, start, stop, or delete domains;
* change providers, model profiles, parsers, embeddings, or retrieval defaults;
* access operational logs, secrets, deployment controls, or other administrative data.

### Administrators

Administrators own all write and operational actions:

* create, start, stop, and delete knowledge domains;
* upload, retry, cancel, archive, or delete documents;
* configure providers, provider credentials, parser options, and model profiles;
* select the one global active chat synthesis profile;
* inspect safe operational diagnostics, jobs, and lifecycle history;
* resolve failed or stuck ingestion/lifecycle operations.

### Isolation model

Context Engine currently uses a **shared trusted corpus** model.

All authenticated users may query and read the same ready documents in active domains. This is intentional. Do not introduce per-user document ownership, organization tenancy, private workspaces, ACL matrices, or enterprise tenancy abstractions unless explicitly approved as a separate product change.

All authorization must still be enforced server-side. Hidden UI controls are never sufficient authorization.

---

## 3. Knowledge domain model

A **Knowledge Domain** is the primary bounded unit of knowledge, retrieval, runtime isolation, and lifecycle management.

A domain:

* has a stable ID, name, lifecycle state, and configuration;
* owns one primary source document in the current product scope;
* has its own LightRAG runtime and retrieval state;
* has a locked embedding configuration after successful ingestion;
* may be started or stopped by an administrator;
* is available to users only when active and healthy;
* is deleted through a deliberate lifecycle flow that clears associated artifacts and runtime state.

Do not generalize domains into arbitrary workspaces, projects, folders, collections, or multi-document tenant containers without an explicit product decision.

### Allowed domain lifecycle

The supported lifecycle is intentionally small:

1. Create
2. Start
3. Stop
4. Delete

Starting a domain must internally prepare the artifacts required for runtime. Do not expose separate user-facing actions such as repair, recreate, regenerate, purge, or rebuild unless explicitly approved.

---

## 4. Document and ingestion model

Document ingestion is an administrator-only asynchronous workflow.

The intended lifecycle is:

```text
Upload
→ validate
→ persist canonical document record
→ parse into canonical document structure
→ produce source-aware content and assets
→ ingest into the domain retrieval runtime
→ poll/index status
→ ready, failed, or cancelled
```

### Core principles

* The original uploaded document must remain traceable to its derived content.
* Parsing must flow through a **canonical document model** so parser implementations can change without changing downstream retrieval, evidence, or UI contracts.
* Parsers may be replaceable, such as Docling or Reducto, but parser choice must not leak parser-specific assumptions throughout the application.
* Derived structures may include pages, sections, chunks, tables, figures, images, and source locators.
* Context Engine may store structural/source metadata locally for navigation and evidence.
* Local chunk data must not become a competing semantic retrieval system or silent fallback.
* LightRAG owns semantic and graph retrieval for a domain.
* A document is queryable only after it is ready and its domain is active.
* Failed, cancelled, deleted, or stale documents must not remain eligible for retrieval.
* Retry, cancellation, deletion, and restart must not create duplicate ingestion, duplicate graph entries, stale chunks, or orphan artifacts.

### Cleanup contract

When an administrator deletes a document or domain, the system must explicitly account for and clean:

* application database records;
* original uploaded files;
* parser artifacts;
* source navigation records;
* chunks and derived assets;
* ingestion jobs and status records;
* LightRAG/vector/graph content;
* generated runtime configuration and domain artifacts.

Archiving versus permanent deletion must be explicit. Never present an archive action as permanent deletion.

---

## 5. Retrieval architecture

Context Engine uses **LightRAG as the semantic retrieval owner**.

Context Engine owns:

* user authentication and authorization;
* domain and document metadata;
* document lifecycle;
* parser normalization;
* source navigation;
* retrieval scope validation;
* evidence mapping;
* chat orchestration;
* operational visibility.

LightRAG owns:

* semantic retrieval;
* graph/vector retrieval;
* domain-specific retrieval index state;
* retrieval result generation.

### Retrieval safety rules

Every query must use a trusted server-side retrieval scope.

The browser may submit a question and an allowed domain selection, but it must not be able to override:

* provider;
* model profile;
* embedding model;
* reranker;
* retrieval top-k;
* retrieval mode;
* system prompt;
* hidden domain filters;
* internal LightRAG controls.

Retrieval defaults belong to trusted server/domain configuration.

The system must prevent:

* cross-domain retrieval;
* retrieval from failed, deleted, cancelled, or non-ready documents;
* fallback to stale local semantic stores;
* citations to evidence that was not actually retrieved;
* generated citations that do not map to valid source evidence.

---

## 6. Chat synthesis contract

Chat is a grounded retrieval-and-synthesis experience, not unrestricted model chat.

### Active synthesis profile

There is one globally active chat synthesis profile selected by an administrator in Settings.

Each submitted question must:

1. resolve the current global active profile server-side;
2. freeze that profile for the duration of the request;
3. retrieve evidence within the authorized domain scope;
4. synthesize only from the retrieved evidence and trusted prompt contract.

The browser must not choose or override the provider, model, prompt profile, or retrieval controls.

### Missing configuration behavior

The chat composer remains available when no global active synthesis profile is configured.

When a user submits a question:

* the client preserves the typed question;
* the client displays a clear toast explaining that an administrator must configure an active model in Settings;
* the backend defensively returns a typed configuration-unavailable response.

### Failure behavior

When retrieval succeeds but synthesis has a transient provider failure:

* make one bounded retry;
* use the same frozen synthesis profile;
* do not switch provider, model, embedding model, or retrieval configuration;
* do not change active-profile state;
* do not offer a user-facing “Retry synthesis” control.

When synthesis still fails after the bounded retry:

* return safe, structured evidence-only output;
* preserve the retrieved sources;
* show a clear user-safe explanation;
* retain safe diagnostic context for administrators.

A new submitted user question is the only mechanism that creates another synthesis attempt.

---

## 7. Evidence and source-navigation contract

Evidence is a first-class product feature.

Every retrieved source should be representable with stable identifiers and enough metadata to support user navigation, including where available:

* domain ID;
* document ID;
* document title;
* source path;
* page;
* section;
* chunk ID;
* reference ID;
* figure/table/image association;
* source excerpt or structured metadata.

The answer and evidence must remain distinct:

* generated prose is not evidence;
* evidence comes from the retrieval result;
* evidence must be traceable to accessible source content;
* the UI must never display invented or unavailable citations.

The right-side context experience is session-scoped. It accumulates relevant retrieved context from chat interactions during the active session. It is not primarily a static document-tree browser.

Durable chat history and long-term saved sessions are explicitly deferred unless separately approved.

---

## 8. Configuration and provider model

Administrators manage providers and model profiles from Settings.

The application may support multiple provider adapters, but provider flexibility must not create runtime ambiguity.

### Configuration rules

* Provider credentials are server-side secrets.
* Secrets must never reach browser state, client bundles, user-safe errors, or ordinary logs.
* The active chat synthesis profile is global and server-resolved.
* The embedding model is selected for a domain and locked after successful ingestion.
* Changing embeddings must require an explicit reindex/migration strategy; incompatible vectors must never be silently mixed.
* Parser choice is configurable behind the canonical document model.
* Domain runtime configuration is controlled by trusted server-side settings, not browser payloads.
* Runtime and UI configuration must not drift.

---

## 9. Operational architecture

The system is designed for a small internal deployment, not hyperscale.

The intended logical components are:

```mermaid
flowchart LR
    U[Authenticated user] --> FE[Web application]
    FE --> API[Application API]

    API --> AUTH[Authentication and authorization]
    API --> DB[(Application database)]
    API --> Q[Queue and job state]
    API --> RAG[Per-domain LightRAG runtime]
    API --> FILES[Original files and derived artifacts]
    API --> LLM[Configured provider]

    WORKER[Background ingestion worker] --> DB
    WORKER --> Q
    WORKER --> FILES
    WORKER --> RAG

    POLLER[Status poller] --> DB
    POLLER --> RAG

    ADMIN[Administrator] --> API
    API --> CONTROL[Private lifecycle control plane]
    CONTROL --> RUNTIME[Domain runtime management]
```

### Architecture boundaries

The browser communicates only with the application API.

The browser must never directly access:

* Docker socket controls;
* deployment-control services;
* raw LightRAG administration endpoints;
* provider credentials;
* internal database credentials;
* worker or queue internals.

Lifecycle control must remain private and server-mediated. Administrative lifecycle actions must be authorized, audited, and safe to retry.

---

## 10. Reliability and operational behavior

The application must favor explicit state and safe recovery over optimistic assumptions.

### Required qualities

* Every upload, ingest, retry, cancellation, delete, domain start, and domain stop operation has a stable operation/job identity.
* Background work is idempotent or protected by deterministic uniqueness rules.
* Per-domain ingestion is serialized narrowly enough to avoid conflicting writes without blocking unrelated domains.
* Job/database state and queue dispatch must be reconciled after worker crashes or restarts.
* A document/domain marked deleting cannot later become ready because a delayed poller or remote ingestion response arrives.
* Domain delete must stop/fence runtime work before canonical metadata/artifacts are removed.
* Admin users can see safe lifecycle and ingestion diagnostics.
* Standard users see clear typed states rather than raw upstream errors.
* Logs contain correlation IDs, domain IDs, document IDs, job IDs, and safe provider/error categories.
* Logs must not contain secrets or unnecessary raw sensitive document content.

---

## 11. Deliberate non-goals

Do not add these unless an explicit product decision approves them:

* Kubernetes;
* microservice decomposition for its own sake;
* a second vector database or second retrieval engine;
* local semantic retrieval fallback;
* a broad agent framework;
* autonomous web browsing;
* background sub-agent orchestration;
* multi-provider automatic failover;
* event buses or distributed workflow platforms;
* enterprise tenant/workspace abstraction;
* multi-region deployment;
* complex collaboration/session persistence;
* general-purpose document management features.

Prefer the smallest implementation that makes the existing product contract safer, clearer, and easier to operate.

---

## 12. Greenfield refactor rules

A greenfield implementation may change internal code structure, framework boundaries, module names, data access patterns, queue implementation, or deployment packaging only when it preserves the contracts above.

Before implementing, produce:

1. A current-to-target mapping of every major runtime responsibility.
2. A list of preserved public/API/UI behaviors.
3. A list of intentionally removed legacy behaviors.
4. A data ownership map.
5. A migration plan for documents, domains, jobs, settings, provider profiles, and artifacts.
6. A risk register showing where behavior could drift.
7. An adoption matrix for every reference architecture pattern:

| Reference pattern | Adopt / Adapt / Reject | Why | Context Engine impact | Complexity impact |
| ----------------- | ---------------------- | --- | --------------------- | ----------------- |

Do not copy a reference repository’s abstractions merely because they are mature or popular.

For every proposed change, state:

* what Context Engine behavior is preserved;
* what invariant is improved;
* what data owner is canonical;
* how authorization is enforced;
* how the change fails and recovers;
* how it is tested;
* whether it reduces or increases entropy.

---

## 13. Required acceptance scenarios

The refactor is not complete until these flows are proven end to end:

1. User logs in and can query an active shared domain.
2. User cannot invoke admin write/lifecycle operations.
3. No active synthesis profile preserves the typed question and returns a typed configuration state.
4. Retrieval succeeds and synthesis succeeds with mapped source evidence.
5. Retrieval succeeds and synthesis fails; the user receives evidence-only output.
6. A user cannot override model/provider/top-k/retrieval mode through browser input.
7. Admin uploads a document and can reopen visible ingestion progress.
8. Failed ingestion can retry without duplicates.
9. Cancellation and deletion do not leave queryable stale content or orphan artifacts.
10. Domain start/stop/delete are private, authorized, auditable, and idempotent.
11. A deleted or failed document cannot be retrieved or cited.
12. Worker restart or queue interruption produces recoverable, visible job state.
13. Provider secrets never appear in browser payloads, logs, or user-facing errors.
14. Concurrent chat and ingestion across 5–10 users does not allow one domain’s background work to corrupt another domain.

## Final instruction

Preserve Context Engine’s identity as a small, grounded, administrator-curated, evidence-first knowledge system.

When uncertain, choose the simpler design that:

* keeps ownership explicit;
* keeps operations private and auditable;
* keeps retrieval scoped;
* keeps evidence traceable;
* keeps administration centralized;
* avoids duplicate sources of truth;
* avoids new infrastructure unless it solves a verified need.
