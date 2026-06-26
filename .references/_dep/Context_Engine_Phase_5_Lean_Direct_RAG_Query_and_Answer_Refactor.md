# Context Engine — Phase 5 Lean Direct-RAG Query and Answer Refactor

**Status:** Greenfield architecture decision and coding-agent implementation plan  
**Scope:** One authorized direct-RAG query path; query eligibility; private LightRAG retrieval; Phase 4 evidence mapping; Context Engine answer synthesis; SSE; browser session state.  
**Depends on:** Context Engine purpose and permissions; Knowledge Domain; Provider credentials/model lifecycle; Phase 4 Lean Source Document and Evidence Refactor; Lean Runtime and Storage Boundary.  
**Does not define:** Domain lifecycle, filesystem layout, parsing, source artifacts, index-unit construction, LightRAG pre-chunk handoff, provider secret storage, or administrator settings UI.

---

## 1. Decision Summary

Context Engine has one production query behavior:

```text
direct_rag
```

It is an internal implementation detail, not a browser-selectable platform feature.

For every submitted question, Context Engine performs this fixed flow:

```text
authenticate and authorize domain
→ resolve the one active source and its current LightRAG binding
→ verify runtime and source query eligibility
→ call private LightRAG structured retrieval
→ accept only Phase 4-mapped evidence
→ assemble a small grounded answer prompt
→ stream an answer from the frozen global synthesis profile
→ return mapped sources and a terminal outcome
```

The browser does not choose a document, retrieval mode, provider, model, prompt, embedding setting, LightRAG option, or query method. A domain already has zero or one active source document, so `domainId` is the complete product scope.

```mermaid
flowchart LR
    B[Authenticated Browser] --> Q[POST /chat/query/stream]
    Q --> S[Resolve Query Scope]
    S --> LR[Private LightRAG Retrieval]
    LR --> M[Phase 4 Evidence Mapping]
    M --> P[Grounded Prompt Assembly]
    P --> A[Context Engine Answer Provider]
    A --> E[SSE: sources, delta, complete]
    E --> C[Browser Session State]
```

### Final ownership

```text
Context Engine owns:
authorization → query eligibility → private runtime gateway
→ evidence mapping → source navigation → grounded prompt assembly
→ frozen answer-profile use → SSE and safe failures.

LightRAG owns:
embeddings → vectors → graph → hybrid retrieval → post-handoff index state.

Phase 4 owns:
source document → source manifest → index units → LightRAG binding
→ source-unit-to-viewer mapping.

Browser owns:
typed question → bounded current conversation → answer/source display
→ session-only accumulated context.
```

---

## 2. Query Invariants

1. **One browser route.** `POST /chat/query/stream` is the sole production browser query endpoint.
2. **One active method.** `direct_rag` is the only active query behavior. Do not build a dispatcher, executor protocol, mode registry, agent framework, or user-facing method selector.
3. **Domain-only scope.** The browser submits a `domainId`; Context Engine resolves the only active source document server-side.
4. **Server-first authorization.** Context Engine authorizes the domain before resolving source, runtime, binding, or provider profile.
5. **Private LightRAG.** Browser clients never receive a runtime URL, service key, workspace path, container identity, raw LightRAG request, or raw upstream error body.
6. **LightRAG is the only semantic retriever.** Context Engine does not fall back to local units, source text, vectors, graph data, browser history, or another retrieval provider.
7. **Mapped evidence only.** Only retrieval hits that Phase 4 maps through the current binding and source manifest may be shown or supplied to answer synthesis.
8. **No text-derived citations.** Returned chunk text, filenames, and paths are never used to infer source identity.
9. **No browser retrieval knobs in v1.** The private LightRAG request omits retrieval overrides so domain-level LightRAG defaults remain authoritative.
10. **One frozen synthesis profile.** Context Engine resolves the administrator-selected global active chat profile once at request start. A turn never changes provider, model, credential, or prompt configuration mid-flight.
11. **One safe retry only.** A transient synthesis failure may retry once with the same frozen profile before any answer delta is emitted. It must not change the profile or rerun retrieval.
12. **Evidence-only on synthesis failure.** Successful retrieval plus mapped evidence plus unsuccessful synthesis returns sources only. No invented answer, citation, fallback provider, or silent model switch.
13. **No query persistence.** Chat turns, source cards, answer text, retrieval traces, citations, and the context ledger remain browser-session state. Only existing safe application logs may record correlation metadata.
14. **No status mirror.** Query eligibility reads current runtime availability and source readiness when needed; it does not create a second status database.

---

## 3. Minimal Browser and Server Contract

### 3.1 Browser request

```http
POST /chat/query/stream
Accept: text/event-stream
Content-Type: application/json
```

```ts
type BrowserChatQueryRequest = {
  domainId: string;
  question: string;

  answerStyle?: "concise" | "balanced" | "detailed";

  conversation?: Array<{
    role: "user" | "assistant";
    content: string;
  }>;
};
```

`conversation` is a bounded browser-session convenience, not durable chat history. Validate it at the route boundary with fixed limits appropriate for the deployment, for example:

```text
question: non-empty, maximum 8,000 characters
conversation: maximum 6 messages
conversation message: maximum 2,000 characters
answerStyle: one fixed enum value
```

The limits are code constants near the route validation, not a policy engine or administrator settings surface.

### 3.2 Rejected fields

Reject unsupported request fields with `422 invalid_query_request`. Do not ignore them silently.

```text
sourceDocumentId
mode
queryMethod
retrievalMethod
answerProfileId
promptProfileId
modelProfileId
provider
providerUrl
providerApiKey
embeddingProfile
systemPrompt
developerPrompt
rawPrompt
topK
chunkTopK
keywordHints
reranker
workspace
runtimeUrl
LightRAG request object
Docker or internal control fields
```

### 3.3 Server-local values

The route creates private request-scoped values. They are not persisted and do not need public DTO families or framework modules.

```ts
type QueryScope = {
  domainId: string;
  sourceDocumentId: string;
  bindingId: string;
  logicalDocumentKey: string;
  sourceManifestRef: string;
};

type FrozenChatProfile = {
  profileId: string;
  providerConfigId: string;
  model: string;
};
```

`QueryScope` comes from existing domain/source services. `FrozenChatProfile` comes from the global active profile at request start. Neither is browser-supplied.

---

## 4. Query Eligibility

`resolveQueryScope(user, domainId)` is a small composition function, not a separate query-policy subsystem.

```text
1. Require authenticated user.
2. Authorize the requested domain.
3. Require domain lifecycle = running.
4. Require current bounded runtime availability = available.
5. Resolve the one active SourceDocument.
6. Require a non-deleted accepted LightRAGIndexBinding for its current revision.
7. Read current pinned LightRAG document readiness.
8. Return QueryScope or one safe failure code.
```

| Condition | Safe query failure |
|---|---|
| Domain stopped | `domain_stopped` |
| Domain starting | `domain_starting` |
| Domain deleting | `domain_deleting` |
| Runtime cannot be reached | `domain_unavailable` |
| No source or preparation is active | `document_preparing` |
| Binding absent or LightRAG document not ready | `document_not_ready` |
| No global chat profile configured | `synthesis_unavailable` |

Pre-stream failures return ordinary safe HTTP responses. The browser preserves the typed question and displays the relevant toast or status state.

Do not add a background query worker, health-poller, query-state table, or durable readiness cache. The existing bounded availability probe and approved LightRAG status call are sufficient at this scale.

---

## 5. Private LightRAG Retrieval Contract

### 5.1 Request

The trusted server-side gateway calls the selected domain runtime. The initial greenfield request intentionally contains no retrieval override fields.

```ts
type PrivateDirectRagRequest = {
  query: string;
};
```

The runtime is already domain-scoped. Omitting retrieval settings lets the pinned domain’s LightRAG configuration apply its own default mode, top-k, token budgets, and reranking behavior.

### 5.2 Required structured evidence

The pinned LightRAG adapter must return data that lets Context Engine validate each hit without parsing its text.

```ts
type LightRAGRetrievalHit = {
  sourceUnitId: string;
  score?: number;
  text?: string;
};

type LightRAGRetrievalResult = {
  hits: LightRAGRetrievalHit[];
};
```

`sourceUnitId` is mandatory for any usable hit. It is the Phase 4 identity returned by the narrow pre-chunked ingestion adapter. The query gateway may discard other upstream fields rather than inventing a broad normalized retrieval schema.

The exact upstream `/query/data` payload and response remain a pinned-version integration detail. The gateway converts only what this phase needs: query in, structured hits out.

---

## 6. Evidence Mapping and Grounded Context

### 6.1 Mapping rule

For each LightRAG hit:

```text
sourceUnitId
→ current LightRAGIndexBinding
→ SourceManifest.indexUnits[sourceUnitId]
→ linked SourceBlocks and SourceArtifacts
→ opaque sourceRef for the authorized viewer
```

Phase 4 resolves this mapping. Phase 5 does not read source files, parse the manifest itself, or inspect raw parser output.

```ts
type MappedEvidence = {
  sourceRef: string;
  label: string;
  excerpt: string;
  indexText: string;
};
```

`indexText` remains server-only after mapping. The browser receives `sourceRef`, label, and a bounded display excerpt, not raw source storage metadata.

### 6.2 Suppression rule

```text
No LightRAG hits
→ no_grounded_context

Some hits map and some do not
→ use only mapped hits

All hits are unmapped, stale, or bound to a different source revision
→ no_grounded_context
```

Never show an unmapped item as a citation, never append it to the answer prompt, and never substitute a filename, text match, or generic document link.

### 6.3 Grounded prompt assembly

Use one fixed application-owned prompt template paired with the pinned LightRAG retrieval context shape. Do not build a prompt-profile catalog.

```text
fixed Context Engine grounding instruction
+ bounded user answer-style instruction
+ bounded browser-session conversation
+ mapped index-unit text with safe source labels
+ current user question
```

The prompt builder is a small private function located with the chat query use case. It does not duplicate LightRAG’s retrieval or answer-generation implementation.

---

## 7. Answer Synthesis and SSE

### 7.1 Synthesis behavior

```text
resolve global active chat profile once
→ assemble grounded prompt from mapped evidence
→ attempt provider stream
→ if transient failure occurs before any delta: retry once using same frozen profile
→ otherwise finish stream or return evidence-only outcome
```

The retry is bounded and must not:

```text
rerun retrieval
switch provider
switch model
switch profile
change prompt configuration
change evidence
```

### 7.2 SSE events

Use only three events.

```ts
type SourcesEvent = {
  sources: Array<{
    sourceRef: string;
    label: string;
    excerpt: string;
  }>;
};

type DeltaEvent = {
  text: string;
};

type CompleteEvent = {
  outcome:
    | "answered"
    | "evidence_only"
    | "no_grounded_context"
    | "retrieval_failed";
  code?: string;
};
```

Event sequence:

```text
mapped evidence exists
→ event: sources
→ zero or more event: delta
→ event: complete

no mapped evidence
→ event: complete { outcome: no_grounded_context }

retrieval fails after stream starts
→ event: complete { outcome: retrieval_failed, code: safe_code }

synthesis fails after sources
→ event: sources
→ event: complete { outcome: evidence_only, code: synthesis_failed }
```

Use normal HTTP status responses for failures discovered before stream commitment. Include a correlation ID only in standard response headers or safe logs, not as a separate event protocol.

### 7.3 Browser abort

When the browser aborts or disconnects:

```text
cancel the in-flight private retrieval or provider stream where the client supports cancellation
→ stop emitting events
→ do not persist partial answer, evidence, or turn state
→ retain only safe existing correlation metadata if already logged
```

Cancellation is resource cleanup, not a new user-facing retry, job, or recovery workflow.

---

## 8. Browser Session State

The browser keeps the current conversation, visible source cards, rendered answer, and accumulated context as ordinary client state for the active session.

Do not create a second "context ledger" persistence model or a retrieval-history feature in this phase. The existing chat/session state is sufficient:

```text
submit question
→ receive mapped source cards
→ render answer deltas
→ append visible items to current client session
→ discard when session is reset or the browser state is lost
```

Source opening always calls the authorized Context Engine source-view route with `sourceRef`. The browser does not reconstruct paths, load manifest files, or call LightRAG.

---

## 9. Minimal Implementation Shape

Keep implementation close to the existing application boundaries.

| Code location / function | Responsibility | Persistent writes |
|---|---|---:|
| `POST /chat/query/stream` | request validation, stream lifecycle, safe HTTP errors | none |
| `resolveQueryScope` | reuse domain, availability, source, binding, and LightRAG-ready checks | none |
| existing private LightRAG gateway | call pinned retrieval endpoint and return minimal structured hits | none |
| Phase 4 `resolveMappedEvidence` | resolve valid unit identity to server-only context and browser-safe source card | none |
| `buildGroundedPrompt` | fixed prompt assembly from mapped units | none |
| existing chat provider client | stream answer using frozen global active profile | none |
| existing safe API logging | correlation / safe outcome only | existing log path only |

Do not create `QueryExecutor`, `QueryDispatcher`, `RetrievalTraceRepository`, `EvidenceRepository`, `CitationRepository`, `PromptCatalog`, `QueryPolicyEngine`, query queue, event bus, or cache.

---

## 10. Delivery Scope and Acceptance Criteria

### Deliver

- one `POST /chat/query/stream` route;
- minimal browser request validation;
- server-side domain/source/binding/profile resolution;
- one private LightRAG structured retrieval gateway call;
- Phase 4 mapped-evidence consumption;
- one fixed grounded prompt builder;
- frozen global chat-profile use with one same-profile pre-delta retry;
- `sources`, `delta`, and `complete` SSE events;
- browser-only session state and authorized source opening;
- safe failure mapping and abort propagation.

### Acceptance criteria

- A user cannot query an unauthorized, stopped, deleting, unavailable, preparing, or unready domain/source.
- The browser cannot control provider, model, prompt, LightRAG URL, workspace, retrieval mode, top-k, reranking, or document selection.
- Omitted retrieval controls mean no overrides are sent; LightRAG domain defaults apply.
- Every displayed source maps through the current Phase 4 binding and manifest.
- An unmapped or stale LightRAG hit cannot become a citation or synthesis context.
- A no-hit or all-unmapped result is `no_grounded_context`, not a local fallback answer.
- A provider failure after successful evidence mapping yields evidence-only output.
- Any synthesis retry uses the same frozen profile and evidence exactly once.
- Chat history, sources, answer text, and context accumulation are not persisted in new tables.
- Browser abort stops in-flight work where supported and leaves no partial durable query record.

---

## 11. Required Tests

### Authorization and scope

- Unauthenticated request is rejected.
- A standard user cannot query an unauthorized domain.
- Domain ID cannot be used to reach another runtime, source, workspace, or provider configuration.
- Stopped, starting, deleting, unavailable, preparing, and unready conditions return safe typed failures.

### Request boundary

- Invalid question, history, and answer-style values are rejected.
- Unsupported fields such as `sourceDocumentId`, model/profile fields, LightRAG payloads, and retrieval controls are rejected.
- Browser request never influences provider, model, credentials, runtime URL, source manifest path, workspace, or retrieval defaults.

### Retrieval and mapping

- Private retrieval uses the authorized domain runtime only.
- A valid `sourceUnitId` resolves through the current binding and produces a source card.
- A different-domain, stale-revision, unknown, or missing `sourceUnitId` is suppressed.
- Mixed valid and invalid hits use only valid mapped evidence.
- All invalid/unmapped hits produce `no_grounded_context`.
- The query path never reads a local vector store, graph, or fallback source text corpus.

### Synthesis and SSE

- `sources` precedes any `delta`.
- Successful synthesis emits `sources`, one or more `delta`, then `complete: answered`.
- Provider transient failure before first delta retries once using the same frozen profile.
- Provider failure after mapping emits `complete: evidence_only` without invented text.
- No evidence emits `complete: no_grounded_context` and does not call the answer provider.
- Browser disconnect cancels supported upstream work and creates no persisted query record.

---

## 12. Explicit Non-Goals

Do not add:

- local semantic search, vectors, BM25, graph queries, source-text fallback, or retrieval-provider failover;
- browser-side document choice within a domain;
- browser-controlled retrieval controls, reranking controls, query methods, prompt profiles, answer profiles, model profiles, or providers;
- a generic query executor, dispatcher, agent platform, tool system, queue, event bus, or workflow engine;
- persistent chat history, answer cache, evidence/citation history, retrieval traces, context-ledger tables, or session database;
- a broad prompt-management platform or versioned prompt catalog;
- duplicate LightRAG status, retry, or readiness tables;
- raw LightRAG errors, runtime logs, paths, workspace contents, service credentials, or provider configuration in browser responses;
- query caching or automated provider failover.

---

## Final Boundary Statement

```text
Phase 5 owns:
one authorized direct-RAG query path
→ one private LightRAG retrieval call
→ one Phase 4 evidence-mapping gate
→ one frozen Context Engine synthesis profile
→ three simple SSE events.

Phase 4 owns:
source identity and evidence resolution.

LightRAG owns:
all semantic retrieval behavior and retrieval-index state.

The browser owns:
only session-scoped display and conversation state.
```
