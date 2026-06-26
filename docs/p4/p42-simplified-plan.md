# Phase 4 Architecture Diagrams — Junior Dev Guide

ASCII maps for how Phase 4 fits together. Canonical detail: [`ce-p4-source-documents-canonical-preparation.md`](../ce-p4-source-documents-canonical-preparation.md).

---

## 1. Big picture — what you build

```
  curl / httpx tests / admin API client
              |
              v
      +-------------------+
      |  Context Engine   |
      |  API (FastAPI)    |
      |  Phase 1 auth     |
      |  Phase 2 parser   |
      |  Phase 3 domains  |
      |  Phase 4 sources  |
      +-------------------+
         |            |
         v            v
  +-----------+  +----------------------+
  | PostgreSQL|  | SourceStore (.data)  |
  | source_   |  | originals + staging  |
  | documents |  | + prepared images    |
  | operations|  +----------------------+
  | blocks    |            ^
  | images    |            |
  +-----------+            |
         ^                 |
         | claim / publish |
         |                 |
  +---------------------------+
  | Source Preparation Worker |
  | Docling or Reducto        |
  | normalize + validate      |
  +---------------------------+

  Phase 5 later:
  prepared blocks -> IndexUnitBuilder -> LightRAG
```

**Explain:** Admin uploads source files into one domain. API saves original fast and returns. Worker parses in background. DB stores flat ordered Markdown blocks + extracted images. No LightRAG indexing yet. No browser UI. Member cannot upload or read sources.

**Phase 4 proof chain:**

```
admin login
    -> POST upload PDF into running domain
    -> source state=pending, operation=queued
    -> worker claims, parses, validates, publishes
    -> source state=prepared, blocks + images in DB
    -> GET outline = heading tree (derived, not stored)
admin retry after fail
    -> new operation, same original file
admin cancel
    -> stale worker cannot publish
admin DELETE
    -> all DB rows + source/ folder gone
member login
    -> every /admin/domains/*/sources/* = 403
Phase 4 code
    -> zero LightRAG upload/index/query calls
```

---

## 2. Phase boundary — in vs out

```
  PHASE 4 (build now)              NOT PHASE 4 (defer)
  -------------------              --------------------
  admin source upload              LightRAG upload/index/query
  immutable original file          embeddings / vectors
  background preparation           knowledge graph
  flat source_blocks               retrieval / chat / citations
  extracted source_images          member source viewer
  derived outline (headings)       original download
  retry / cancel / hard delete     image download
  Postgres-as-queue worker         document revisions
  Docling + Reducto adapters       archive / restore
  generation stale guard           persisted node tree
  domain delete purges sources     Redis / RQ / Celery
                                   generic jobs platform
```

**Explain:** Phase 4 = source content preparation only. One domain holds many source documents. Replace a bad source = delete it, upload again. Same file twice in same domain = reject (SHA-256 duplicate).

**Cardinality rule:**

```
One domain
  -> zero or many source documents

One source document
  -> one immutable original
  -> one frozen parser profile
  -> one preparation lifecycle at a time
  -> many ordered blocks
  -> zero or many images
```

---

## 3. Docker startup — five static services + dynamic runtimes

```
  docker compose up --build
           |
           v
  +------------------+
  |    postgres      |  app DB + ce_lr_* + source tables
  |  (no host port)  |
  +--------+---------+
           | healthy
           v
  +------------------+
  |     migrate      |  alembic upgrade head
  |  (runs once)     |  0001..0004
  +--------+---------+
           | success
           v
  +------------------+       +------------------------+
  |       api        |       |   domain-controller    |
  |  :8010 (dev)     | ----> |   (Phase 3, unchanged) |
  +------------------+       +------------------------+
           |
           v
  +---------------------------+
  | source-preparation-worker |
  | no public port            |
  | no docker.sock            |
  | .data/source/ mount only  |
  | Postgres claim loop       |
  +---------------------------+
           |
           v (Phase 3 still creates per-domain LightRAG on admin start)
  +------------------------+
  | ce-lr-<id>-<fingerprint>|
  | empty until Phase 5     |
  +------------------------+
```

**Explain:** Phase 4 adds one worker container. Worker uses PostgreSQL as queue (`FOR UPDATE SKIP LOCKED`). No Redis, RQ, Celery, poller, or event bus. Worker never touches LightRAG network or `workspace/`.

**New `.env` (Phase 4 adds):**

```
SOURCE_PREPARATION_TIMEOUT_SECONDS=900
SOURCE_PREPARATION_LEASE_SECONDS=960
SOURCE_PREPARATION_IDLE_SLEEP_SECONDS=1
MAX_SOURCE_UPLOAD_BYTES=52428800
MAX_SOURCE_BLOCKS=50000
MAX_SOURCE_IMAGE_BYTES=524288000
PREPARED_SOURCE_SCHEMA_VERSION=1
```

---

## 4. Code layers — who owns what

```
  HTTP request (admin only)
       |
       v
  +------------------+     +---------------------------+
  | api/v1/          | --> | SourceDocumentService     |
  | admin_sources.py |     | upload/retry/cancel/delete|
  +------------------+     | read summary/outline      |
       ^                   +---------------------------+
       |                              |
  require_admin                       v
  (Phase 1 auth)           +---------------------------+
                             | SourceRepository          |
                             | SQL only                  |
                             +---------------------------+
                                          |
                                          v
                             +---------------------------+
                             | SourceStore               |
                             | path-safe file I/O        |
                             +---------------------------+

  worker loop (NOT HTTP)
       |
       v
  +---------------------------+
  | source/worker.py          |
  | claim -> parse -> publish |
  +---------------------------+
       |
       +--> parsers/docling.py | parsers/reducto.py
       +--> validation.py (validate_prepared_source)
       +--> TrustedRuntimeResolver.resolve_active_parser()
            (Phase 2 private — never HTTP response)
```

**Explain:** Route = HTTP in/out only. Service = upload rules, retry/cancel guards. Repo = DB. Store = filesystem under `source/`. Worker = slow parse work. API never parses. Worker never checks browser cookies.

**Bad:**

```
route parses PDF inside POST handler          (NO)
browser sends parser profile or API key       (NO)
worker returns raw Docling JSON to client     (NO)
persist parser-native JSON in DB              (NO)
add source_nodes / parent_id tree table       (NO)
call LightRAG from upload or worker           (NO)
```

**Good:**

```
route -> SourceDocumentService -> SourceStore + SourceRepository
worker -> ParserAdapter -> PreparedSource -> validate -> publish
parser profile frozen on source row at upload time
outline derived from heading blocks at read time
```

---

## 5. Storage layout — extend Phase 3 domain folder

```
.data/
└── lightrag/
    └── domains/
        └── <domain-id>--<instance>/
            ├── source/                          <-- Phase 4 owns
            │   └── <source-document-id>/
            │       ├── original/
            │       │   └── source.bin           (immutable)
            │       ├── staging/
            │       │   └── <operation-id>/
            │       │       └── images/
            │       └── prepared/
            │           └── <operation-id>/
            │               └── images/
            ├── workspace/                       <-- LightRAG (Phase 5)
            └── logs/                            <-- controller only
```

**Ownership:**

```
source/       API + preparation worker read/write
workspace/    LightRAG only — API/worker never touch
logs/         domain controller only
```

**Path safety:**

```
Good:  SourceStore builds every path from UUIDs
Bad:   browser sends filePath
Bad:   user filename becomes directory name
Bad:   "../" accepted anywhere
```

**Explain:** Browser sees no local path. LightRAG cannot mount `source/`. Original upload never modified after promotion.

---

## 6. DB model — four new tables

```
  +---------------------------+
  |     source_documents      |
  +---------------------------+
  | id (PK)                   |
  | domain_id (FK)            |---- many sources per domain
  | state: pending|prepared   |
  |       |deleting           |
  | original_filename         |  display only, NOT a path
  | original_mime_type        |
  | original_byte_size        |
  | original_sha256           |
  | parser_profile_id         |  frozen at upload
  | parser_config_revision    |
  | preparation_generation    |  stale-worker guard
  | title, page_count         |
  | prepared_at               |
  | created_by_user_id        |
  +---------------------------+
           | 1:N
           v
  +---------------------------+     +------------------+
  | source_preparation_       |     |  source_blocks   |
  | operations                |     +------------------+
  +---------------------------+     | source_order     |
  | status: queued|running|   |     | kind: text|table |
  |   succeeded|failed|       |     |       |figure    |
  |   cancelled               |     | markdown         |
  | stage: queued|parsing|    |     | heading_level    |
  |   normalizing|            |     | page_start/end   |
  |   materializing|          |     | section_path[]   |
  |   finalizing              |     +------------------+
  | safe_error_code           |              | 1:N
  | lease_expires_at          |              v
  | cancel_requested_at       |     +------------------+
  +---------------------------+     |  source_images   |
                                      +------------------+
                                      | source_block_id  |
                                      | mime_type        |
                                      | sha256           |
                                      | relative_storage |
                                      |   _key           |
                                      +------------------+

  UNIQUE (domain_id, original_sha256)     same file twice -> reject
  UNIQUE one active op per source       (queued OR running)

  NEVER add: source_nodes, CanonicalDocument, source_assets
```

**Explain:** Source document state = durable fact (`pending`, `prepared`, `deleting`). Operation status/stage = current or past work. Do not put `parsing` or `failed` on the source row — that lives on the operation.

**Block kinds (only three):**

```
text    -> headings use headingLevel 1..6 on text blocks
table   -> Markdown table, no headingLevel
figure  -> figure Markdown; images attach here only
```

---

## 7. Flat canonical contract — PreparedSource (temporary)

```
  Docling output  \
                   --> PreparedSource --> validate_prepared_source()
  Reducto output  /                              |
                                                 v
                                    publish blocks + images to DB

  PreparedSource is NEVER a DB row.
  Parser-native JSON is NEVER persisted.
```

**PreparedSource shape:**

```
PreparedSource
├── title
├── pageCount
├── blocks[]          PreparedBlock
│     localId         (adapter-only, before DB IDs)
│     sourceOrder     contiguous from 0
│     kind            text | table | figure
│     markdown
│     headingLevel    1..6 or null
│     pageStart/End
│     sectionPath[]
└── images[]          PreparedImage
      localId
      parentBlockLocalId   must point to figure block
      mimeType, byteSize, sha256
      stagedRelativePath
```

**Outline is NOT stored:**

```
Blocks in DB:
  0  h1  "Results"
  1  h2  "Fatigue Test 1"
  2  text "..."
  3  h2  "Fatigue Test 2"

GET .../outline derives:
  Results
  ├── Fatigue Test 1
  └── Fatigue Test 2
```

**Explain:** Phase 4 stores stable source content. Phase 5 `IndexUnitBuilder` turns blocks into LightRAG input. Phase 6 retrieval links evidence to source block IDs. `SourceBlock != embedding chunk != graph node`.

---

## 8. Validation gate — no partial publish

```
  Parser
    |
    v
  PreparedSource
    |
    v
  validate_prepared_source()
    |
    +-- invalid --> operation=failed, delete staging, source stays pending
    |
    +-- valid ----> atomic publish all blocks + all images
                    source state=prepared
```

**Reject when (examples):**

```
zero blocks
duplicate local IDs
sourceOrder not unique or not contiguous from 0
empty markdown
headingLevel on table/figure
image parent not a figure block
image hash mismatch
too many blocks / too much image bytes
```

**Explain:** All blocks and images publish in one DB transaction, or none do. Never leave half a document in DB.

---

## 9. State model — source vs operation

```
  Source document state (durable):
  pending | prepared | deleting

  Operation status (work):
  queued | running | succeeded | failed | cancelled

  Operation stage (progress detail):
  queued -> parsing -> normalizing -> materializing -> finalizing
```

**Lifecycle:**

```
No row
   | upload
   v
pending ──worker success──> prepared
   |                            |
   +-- worker fail ──> pending + failed op
   +-- cancel ──────> pending + cancelled op
   +-- delete ──────> deleting -> row gone

prepared ──delete──> deleting -> row gone
```

**Example:**

```
source.state = pending
latest operation.status = failed

Means: source exists, not prepared, admin may retry
Does NOT mean: add "failed" to source.state enum
```

---

## 10. Upload flow — API stays fast

```
  Admin                         API                         PostgreSQL + SourceStore
    |                             |                                    |
    | POST .../sources            |                                    |
    | multipart: file only        |                                    |
    |---------------------------->|                                    |
    |                             | require_admin                      |
    |                             | load domain (not deleting)         |
    |                             | stream to intake, SHA-256, MIME    |
    |                             | resolve active parser (Phase 2)    |
    |                             | INSERT source + queued operation   |
    |                             | promote -> original/source.bin     |
    |                             |----------------------------------->|
    | 200 {sourceDocument,        |                                    |
    |      operation}             |                                    |
    |<----------------------------|                                    |

  Browser sends: file binary only
  Browser never sends: parser profile, API key, path, operation ID, generation
```

**Failure cleanup:**

```
DB insert fails     -> remove intake staging
original promote fails -> operation fails safely; worker never parses missing file
duplicate SHA-256   -> reject before second row
```

**Never in response:**

```
storage path, source hash, parser config, secret, worker ID, runtime ID
```

---

## 11. Worker flow — Postgres queue

```
  +------------------+
  | queued operation |
  +--------+---------+
           |
           | SELECT ... FOR UPDATE SKIP LOCKED
           v
  +------------------+
  | running          |  lease_expires_at = now + lease seconds
  +--------+---------+
           |
           +--> parsing        (Docling local or Reducto HTTP)
           +--> normalizing    (adapter -> PreparedSource)
           +--> validate
           +--> materializing  (write staging images)
           +--> finalizing     (promote staging -> prepared/)
           +--> guarded publish (blocks + images, one txn)
           v
  +------------------+
  | succeeded        |  source.state = prepared
  +------------------+
```

**Claim query (concept):**

```sql
SELECT id FROM source_preparation_operations
WHERE status = 'queued'
ORDER BY created_at
FOR UPDATE SKIP LOCKED
LIMIT 1;
```

**Why SKIP LOCKED?**

```
Worker A claims op 1.
Worker B skips locked op 1, claims op 2.
No double work on same operation.
```

**Explain:** Worker checks cancel at stage boundaries. Expired lease -> `worker_lost` or `cancelled`. No separate poller — worker reconciles stale leases before next claim. No automatic retry — admin retries manually.

---

## 12. Parser adapters — same contract, two backends

```
                    ParserAdapter.prepare()
                              |
              +---------------+---------------+
              |                               |
         DoclingAdapter                  ReductoAdapter
         read original locally           resolve secret privately
         map to PreparedSource           HTTP to Reducto
         delete temp work dir            map to PreparedSource
         never persist Docling JSON      never persist task ID/URL/raw payload
```

**Safe error codes (examples):**

```
unsupported_source_type    parser_timeout
source_too_large           parser_invalid_output
source_unreadable          canonical_validation_failed
parser_unavailable         worker_lost
parser_rejected_source     cancelled
```

**Explain:** Existing source never silently reparses when admin changes parser settings — frozen `parser_profile_id` on source row. Parser change affects new uploads only.

---

## 13. Generation guard — stale worker cannot win

```
  Upload:     preparation_generation = 1
  Retry:      generation += 1, new queued operation
  Cancel:     generation += 1
  Delete:     generation += 1

  Worker may publish ONLY when ALL true:
    source.state = pending
    source.preparation_generation = operation.preparation_generation
    operation.status = running
    cancel_requested_at IS NULL
```

**Stale finish example:**

```
Worker starts op A (generation=1).
Admin cancels -> generation becomes 2.
Worker A finishes late, tries publish with generation=1.
DB rejects publish.
Worker A deletes its staging/prepared folders.
```

**Explain:** Generation blocks late worker output after cancel, retry, or delete. Simpler than distributed locks.

---

## 14. Retry, cancel, delete

**Retry (admin only when):**

```
source.state = pending
latest operation = failed OR cancelled
no queued/running operation

Action:
  generation += 1
  new queued operation
  same original file, same source row
```

**Cancel:**

```
Queued:   mark cancelled immediately
Running:  set cancel_requested_at, generation += 1
          worker exits at next stage check
          no force-kill from browser
```

**Hard delete:**

```
DELETE .../sources/{source_id}

1. verify source belongs to domain_id
2. queued op -> cancel
3. running op -> 409 source_busy
4. state=deleting, generation += 1
5. remove entire source/ folder
6. DELETE source row (cascade ops/blocks/images)
7. 204

Failure: stays deleting; admin repeats DELETE
No archive. No restore. No rollback.
```

---

## 15. Domain delete — purge sources first

```
  DELETE domain (Phase 3)
       |
       v
  domain.state = deleting
       |
       v
  reject new uploads/retries
       |
       v
  for each source in domain:
       queued work  -> cancel
       running work -> request cancel -> source_busy (retry later)
       idle         -> hard-delete source
       |
       v
  all source folders gone
       |
       v
  remove runtime / workspace / logs (Phase 3)
       |
       v
  delete domain row
```

**Explain:** One call path: `DomainLifecycleService` -> `SourceDocumentPurgeService.purge_all_for_domain()`. Never delete domain row while any `source/` folder remains.

---

## 16. Admin API surface

```
Route                                                    | Purpose
---------------------------------------------------------|------------------
POST   /api/v1/admin/domains/{domain_id}/sources         | Upload one file
GET    /api/v1/admin/domains/{domain_id}/sources         | List summaries
GET    .../sources/{source_id}                           | Summary + progress
GET    .../sources/{source_id}/outline                     | Derived headings
GET    .../sources/{source_id}/operations                | Operation history
POST   .../sources/{source_id}/retry                       | Retry failed/cancelled
POST   .../sources/{source_id}/cancel                      | Cancel active work
DELETE .../sources/{source_id}                             | Hard delete
```

**Not in Phase 4:**

```
member source access
original/image download
source replacement route
/structure full block dump
LightRAG upload/status
parser config routes (Phase 2)
```

**Explain:** Every Phase 4 route uses `require_admin`. Outline returns heading metadata + counts — not full document text.

---

## 17. Build order — don't skip steps

```
  Step 1: DB + storage
  (0004 migration, SourceStore, duplicate hash guard, one-active-op index)
      |
      v
  Step 2: PreparedSource contract
  (DTOs, validate_prepared_source(), fixture tests)
      |
      v
  Step 3: Parser adapters
  (DoclingAdapter, ReductoAdapter, safe error mapper)
      |
      v
  Step 4: Worker
  (claim loop, lease recovery, generation guard, atomic publish)
      |
      v
  Step 5: Admin API
  (upload, list, summary, outline, operations, retry, cancel, delete)
      |
      v
  Step 6: Domain delete link
  (SourceDocumentPurgeService.purge_all_for_domain)
      |
      v
  Step 7: Proof
  (OpenAPI snapshot, unit + integration tests, compose smoke)
```

**Explain:** Validator before adapters. Adapters before worker. Worker before upload route returns real queued ops. Jump ahead = rework.

---

## 18. Test gate — must pass before done

```
Docling fixture  -> valid PreparedSource
Reducto fixture  -> same block/image schema
Two different files -> same domain OK
Same file twice    -> duplicate blocked (domain_id + SHA-256)
Failed parse       -> retry works, no duplicate rows/files
Cancel pre-publish -> no blocks/images in DB
Late worker        -> cannot mark source prepared after cancel/retry
Hard delete        -> no DB rows, no source/ folder
Domain delete      -> no source folders before domain row gone
Phase 4            -> zero LightRAG calls
API responses      -> no path, secret, native parser payload
```

---

## 19. Future phases — how they hook in

```
  Phase 4  flat blocks + images in source/
       |
       v
  Phase 5  IndexUnitBuilder -> LightRAG indexing (uses workspace/)
       |
       v
  Phase 6  retrieval evidence -> source block IDs -> authorized navigation
```

**Explain:** Phase 4 makes LightRAG-ready content without calling LightRAG. Domain runtime from Phase 3 stays empty until Phase 5 indexes prepared blocks.

---

## Common junior mistakes

```
MISTAKE                              FIX
--------------------------------     --------------------------------
parse inside upload HTTP handler     worker only
browser picks Docling vs Reducto       server resolves active parser
store Docling/Reducto JSON in DB     PreparedSource -> blocks only
source_nodes / parent_id tree        flat blocks + section_path[]
persist outline table                derive from heading blocks
partial publish on validation fail   all or nothing transaction
automatic retry on parser fail       admin POST retry
Redis/RQ for queue                   Postgres SKIP LOCKED
LightRAG call after prepare          defer to Phase 5
member can list sources              admin routes only
original_filename as filesystem path SourceStore UUID paths only
"failed" on source.state enum        operation.status = failed
reuse file in domain after delete    new upload OK; duplicate only while row exists
```

---

## Junior cheat sheet

| If you think... | Actually... |
|-----------------|-------------|
| "Parse on upload" | Save original + queue; worker parses |
| "Store parser JSON" | Temporary PreparedSource, then flat blocks |
| "Need source_nodes table" | Flat blocks + derived outline |
| "Block = embedding chunk" | Phase 5 IndexUnitBuilder owns chunks |
| "Call LightRAG after parse" | Phase 5; Phase 4 zero LightRAG calls |
| "Add Redis queue" | Postgres claim loop is enough |
| "Retry automatically" | Admin POST retry only |
| "Soft delete / archive" | Hard delete; folder + rows gone |
| "Browser sends parser" | File only; server picks frozen profile |
| "Replace = overwrite upload" | DELETE source, upload new source |

---

## Mental model (one line)

**Admin uploads immutable original into a domain — API records fast, worker parses to flat Markdown blocks and figure images under `source/`, generation blocks stale workers — no LightRAG, no tree table, no member access — delete purges everything; Phase 5 indexes what Phase 4 prepared.**

---

## Related docs

| Doc | Purpose |
|---|---|
| [`ce-p4-source-documents-canonical-preparation.md`](../ce-p4-source-documents-canonical-preparation.md) | Full Phase 4 spec |
| [`p32-architecture-diagrams.md`](../p3/p32-architecture-diagrams.md) | Phase 3 domains (prerequisite) |
| [`p22-architecture-diagrams.md`](../p2/p22-architecture-diagrams.md) | Phase 2 parser config |
| [`p12-architecture-diagrams.md`](../p1/p12-architecture-diagrams.md) | Phase 1 auth foundation |
