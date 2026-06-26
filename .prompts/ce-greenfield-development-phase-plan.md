# Context Engine — Greenfield Development Phase Plan

Act as a senior software architect and production RAG engineer.

Using the attached **Context Engine production-readiness review** and the established Context Engine ground truth, create a **lean phase-by-phase greenfield development plan** for rebuilding the application from scratch.

## Goal

Produce only the ordered list of development phases required to build Context Engine as a reliable, small multi-user RAG application for approximately 5–10 concurrent users.

The phases must be designed as **self-contained vertical slices**. Each phase should produce a coherent, demonstrable capability with a clear test boundary before the next phase begins.

Do not create detailed implementation plans, file structures, database schemas, tickets, code, or exhaustive acceptance criteria yet. I will refine and brainstorm each phase separately afterward.

## Non-negotiable product constraints

Preserve these Context Engine design principles:

* Shared trusted knowledge workspace: all authenticated users can query ready documents in active domains.
* Admin-only writes and operations: domain lifecycle, document upload/retry/cancel/delete, provider configuration, parser selection, and model settings.
* Knowledge Domain is the core operational boundary.
* One private LightRAG runtime and workspace per domain.
* LightRAG owns semantic and knowledge-graph retrieval.
* Context Engine owns authentication, authorization, document lifecycle, canonical parsing, source navigation, evidence mapping, chat orchestration, and operational visibility.
* Retrieval must be domain-scoped and server-authorized.
* Evidence must be traceable to source document/page/section/chunk/assets.
* Chat must return evidence-only output when retrieval succeeds but synthesis fails.
* One globally active synthesis profile is selected by an admin; users cannot override models, providers, prompts, retrieval mode, top-k, or hidden retrieval controls.
* Embedding configuration is selected per domain and locked after successful ingestion.
* Parser implementations must be replaceable behind one canonical document model without affecting downstream retrieval or evidence behavior.
* Browser clients must only access the application API, never Docker controls, LightRAG administration APIs, provider secrets, workers, queues, or database infrastructure.
* Keep the architecture lean. Do not introduce Kubernetes, microservices, event buses, workflow engines, autonomous agents, local semantic fallback retrieval, multi-tenant abstractions, or other infrastructure unless absolutely necessary.

## Phase design rules

Each phase must:

1. Be independently valuable and demoable.
2. Build on stable contracts from prior phases.
3. Have a narrow, explicit test boundary.
4. Avoid creating speculative abstractions for future phases.
5. Establish ownership and lifecycle rules before adding dependent features.
6. Prefer one canonical source of truth for every important state.
7. Resolve known production risks early, especially authorization, lifecycle control, retrieval scoping, and ingestion consistency.
8. Avoid requiring a full completed application before anything can be tested.

## Required output format

Provide a concise ordered list of phases.

For each phase, include only:

| Field                    | Description                                             |
| ------------------------ | ------------------------------------------------------- |
| Phase number and name    | Short, clear name                                       |
| Vertical slice delivered | The user/admin capability that becomes usable           |
| Core scope               | The small set of system responsibilities included       |
| Explicitly deferred      | What must not be added in this phase                    |
| Test boundary            | The smallest meaningful integration or end-to-end proof |

Do not include more than 8–10 phases.

## Required sequencing guidance

The plan should logically progress through these concerns, but you must decide the best grouping and ordering:

* application foundation and trusted API boundary;
* authentication and admin authorization;
* domain registry and private lifecycle control;
* provider/model configuration;
* canonical document ingestion and job lifecycle;
* per-domain LightRAG integration;
* retrieval and evidence mapping;
* grounded streaming chat and synthesis fallback;
* source navigation and user-facing progress/status;
* operational hardening, deletion/reconciliation, backup, and release testing.

## Final section

End with two short sections:

### Critical path

Identify the minimum set of phases required before the first safe internal multi-user pilot.

### Explicit deferrals

List the major capabilities that should remain out of scope until the core application is stable.
