# Context Engine — Phase 4 PRD

## Source Documents + Flat Canonical Preparation

**Status:** Draft greenfield product req
**Delivery:** API-first. No browser UI.
**Depends on:** Phase 1 — Trusted Application Foundation; Phase 2 — Trusted Provider, Model, Parser Configuration; Phase 3 — Knowledge Domains + Private Runtime Lifecycle
**Primary users:** Administrators
**Member users:** No Phase 4 source access
**Target deploy:** One trusted internal deploy; ~5–10 concurrent users
**Deletion policy:** Hard delete only. No archive, restore, tombstone.

---

# 1. Problem

Context Engine needs trusted source preparation before LightRAG indexing, retrieval, evidence, or chat.

Parsers differ:

```text
Docling output != Reducto output
```

Without one internal source contract:

```text
parser details leak
→ API differs by parser
→ Phase 5 indexing branches by parser
→ evidence/source navigation becomes fragile
→ parser swap causes rewrite
```

Phase 4 creates one local preparation boundary.

```text
Admin
→ upload source file
→ retain original
→ parse in background
→ normalize output
→ validate
→ store flat source blocks + images
→ prepared for Phase 5
```

---

# 2. Product Outcome

Admin can upload multiple source documents into one Knowledge Domain.

For each source, admin can:

```text
upload
view safe preparation status
reopen progress/history
inspect safe heading outline
retry failed/cancelled preparation
cancel active preparation
hard-delete source + local artifacts
```

Prepared source means:

```text
original retained
+ parser-neutral blocks stored
+ extracted images stored
+ safe source provenance retained

not:
indexed
queryable
retrievable
citable
available to members
```

Example:

```text
Domain: fatigue

Sources:
  fatigue-report.pdf        -> prepared
  material-properties.docx  -> pending
  test-images.pdf           -> failed
```

---

# 3. Goals

Phase 4 must deliver:

1. Zero or many source documents per domain.
2. One immutable original file per source document.
3. One frozen parser profile reference per source document.
4. One parser-neutral prepared-source contract.
5. Flat ordered Markdown blocks.
6. Optional extracted images linked to figure blocks.
7. Background preparation using PostgreSQL-backed operations.
8. Safe admin progress, summary, outline, retry, cancel, delete APIs.
9. One active preparation operation per source document.
10. Stale-worker fencing after retry, cancel, delete, or worker crash.
11. Verified hard delete of local source files + DB rows.
12. Domain delete removes all source resources before runtime deletion.
13. Zero LightRAG document, index, retrieval, graph, vector, or provider-model calls.
14. Unit, integration, contract, and Compose smoke tests.

---

# 4. Non-Goals

Phase 4 must not build:

```text
LightRAG upload/index APIs
embeddings
vectors
knowledge graph writes
semantic retrieval
chat
SSE
citations
member source viewer
original-file download
image download
document revisions
overwrite/replace source
folders
annotations
collaboration
archive/restore
soft delete
parser-specific browser behavior
Redis
RQ
Celery
Temporal
event bus
generic jobs/workflow framework
local semantic fallback
```

Phase 4 prepares trusted local source data only.

---

# 5. Users + Permissions

| Actor              | Allowed                                                                 | Not allowed                                                |
| ------------------ | ----------------------------------------------------------------------- | ---------------------------------------------------------- |
| Anonymous          | None                                                                    | All source routes                                          |
| Member             | None in Phase 4                                                         | Upload, read source status, outline, retry, cancel, delete |
| Administrator      | Upload, list, inspect, retry, cancel, hard-delete source docs           | Direct parser/provider/storage access                      |
| API                | Authz, upload validation, metadata, operation creation                  | Parsing, Docker, LightRAG calls                            |
| Preparation worker | Parse, normalize, validate, write staged files, publish prepared result | Browser auth, Docker, LightRAG calls                       |
| Parser adapter     | Map parser output -> `PreparedSource`                                   | DB writes, API DTOs, browser behavior                      |

Rules:

```text
Anonymous source request
→ 401 unauthenticated

Member source request
→ 403 forbidden

Admin source request
→ require_admin
→ allowed only after domain/source ownership check
```

Phase 1 session/authz contract remains unchanged.

---

# 6. Product Principles

## 6.1 Domain owns source documents

```text
One domain
→ zero or many source documents
```

Each source document belongs to exactly one domain.

No cross-domain source reuse.

No source collection/folder abstraction.

---

## 6.2 Source document owns one immutable original

Upload accepted:

```text
original file retained unchanged
→ SHA-256 recorded
→ server-generated storage location
→ user filename stored as display metadata
```

Never:

```text
edit original
rewrite original
convert original in place
use user filename as storage path
reuse deleted source original
```

---

## 6.3 Flat canonical source contract

Persist only:

```text
SourceDocument
SourceBlock
SourceImage
SourcePreparationOperation
```

Use temporary parser-normalized DTO only:

```text
PreparedSource
PreparedBlock
PreparedImage
```

Do not persist:

```text
CanonicalDocument DB row
source node tree
SourceLocator table/type
Docling JSON
Reducto JSON
parser task IDs
provider request IDs
parser-native node types
raw parser payload
parser file URL
parser work folder
provider config
credentials
```

---

## 6.4 Source blocks are stable provenance units

```text
SourceBlock
!= embedding chunk
!= IndexUnit
!= LightRAG graph node
!= retrieval result
!= final evidence response
```

Phase ownership:

```text
Phase 4:
SourceBlock = stable source content + provenance.

Phase 5:
IndexUnit = LightRAG indexing input.

Phase 6:
RetrievalEvidence = returned grounded evidence.
```

Do not collapse these concepts.

---

## 6.5 No persisted document tree

Admin outline derives from heading blocks.

```text
Blocks:

0  h1  Results
1  h2  Fatigue Test 1
2  text ...
3  h2  Fatigue Test 2
4  text ...

Derived outline:

Results
├── Fatigue Test 1
└── Fatigue Test 2
```

No `source_nodes`.

No parent IDs.

No stored tree.

Why:

```text
ordered blocks + section path already provide:
  page provenance
  section context
  indexing input
  future evidence/source links

Tree adds state/joins/validation.
No Phase 4 need.
```

---

## 6.6 Parser selection stays trusted

Browser submits file only.

API resolves active parser profile server-side.

Source stores:

```text
parser_profile_id
parser_config_revision
```

Source retry uses frozen parser behavior.

Secrets remain Phase 2 owned:

```text
never source DB
never API response
never browser
never ordinary logs
```

Parser behavior changes affect future uploads only.

Existing source does not silently reparse.

---

## 6.7 Work is operation state

Source state = durable fact.

```ts
type SourceDocumentState =
  | "pending"
  | "prepared"
  | "deleting";
```

Preparation work = operation state.

```ts
type PreparationStatus =
  | "queued"
  | "running"
  | "succeeded"
  | "failed"
  | "cancelled";
```

Do not persist source states:

```text
uploading
parsing
normalizing
failed
cancelled
retrying
indexing
indexed
```

---

## 6.8 Hard delete only

Delete source means:

```text
original absent
staging absent
prepared files absent
source rows absent
operation rows absent
```

No:

```text
archive
deleted folder
trash
restore
tombstone
recovery UI
```

---

# 7. Source Model

## 7.1 Source document

Source document = persistent root.

Owns:

```text
domain ownership
original file metadata
parser profile freeze
preparation state
title
page count
preparation generation
timestamps
```

Core fields:

```text
id
domain_id
state
original_filename
original_mime_type
original_byte_size
original_sha256
parser_profile_id
parser_config_revision
prepared_schema_version
preparation_generation
title
page_count
prepared_at
created_at
created_by_user_id
updated_at
updated_by_user_id
```

Duplicate rule:

```text
UNIQUE(domain_id, original_sha256)
```

Same file twice in same domain:

```text
→ reject duplicate
```

Same file after source hard delete:

```text
→ allowed
```

---

## 7.2 Source block

Source block = ordered normalized content.

```text
Source document
  ├── block 0: heading/text
  ├── block 1: text
  ├── block 2: table
  ├── block 3: figure
  └── block 4: text
```

Allowed kinds:

```text
text
table
figure
```

Other content becomes Markdown:

```text
heading  → text + heading_level
list     → Markdown list
code     → fenced Markdown
equation → Markdown/LaTex text
caption  → figure Markdown
```

Core fields:

```text
id
source_document_id
source_order
kind
markdown
heading_level
page_start
page_end
section_path
created_at
```

Rules:

```text
source_order starts at 0
source_order unique per source
Markdown non-empty
heading_level null or 1..6
page range valid
section path safe display labels only
```

---

## 7.3 Source image

Source image = optional extracted image.

```text
Figure block
  └── source image
```

Core fields:

```text
id
source_document_id
source_block_id
mime_type
byte_size
sha256
relative_storage_key
created_at
```

Image inherits page/section provenance from parent block.

Do not add now:

```text
table export
page render
thumbnail
bounding box
OCR overlay
asset-specific locator
```

---

## 7.4 PreparedSource

`PreparedSource` exists only in worker memory.

```ts
type PreparedSource = {
  title: string | null;
  pageCount: number | null;
  blocks: PreparedBlock[];
  images: PreparedImage[];
};
```

Purpose:

```text
Docling output  \
                 → PreparedSource → validate → DB publish
Reducto output  /
```

No parser-native object crosses adapter boundary.

---

# 8. Source Preparation Lifecycle

## 8.1 State diagram

```text
No source
   |
   | upload
   v
pending
   |
   +-- worker succeeds --> prepared
   |
   +-- worker fails ----> pending + failed operation
   |
   +-- worker cancelled -> pending + cancelled operation
   |
   +-- delete ----------> deleting -> row absent

prepared
   |
   +-- delete ----------> deleting -> row absent
```

## 8.2 Operation stages

```ts
type PreparationStage =
  | "queued"
  | "parsing"
  | "normalizing"
  | "materializing"
  | "finalizing";
```

Admin sees:

```text
operation status
current stage
started time
updated time
safe failure code
cancel requested flag
```

No fake percentage/progress estimate.

---

## 8.3 Upload workflow

```text
Admin uploads file
  |
  v
API validates auth/domain/file
  |
  v
API resolves trusted parser profile
  |
  v
API stores immutable original
  |
  v
DB creates:
  source state=pending
  preparation operation=queued
  |
  v
API returns safe source summary
```

API validates:

```text
admin session
domain exists
domain not deleting
file exists
file size allowed
MIME type allowed
content signature matches source type
active parser profile exists
active parser supports MIME type
same file hash not already in domain
```

API does not parse file.

---

## 8.4 Worker workflow

```text
Queued operation
  |
  v
Worker claims operation
  |
  v
Parse original
  |
  v
Normalize parser output -> PreparedSource
  |
  v
Validate PreparedSource
  |
  v
Write extracted images to staging
  |
  v
Guarded DB publish
  |
  v
Source = prepared
Operation = succeeded
```

Worker uses PostgreSQL-backed operation claim.

One worker enough for current internal deployment.

No Redis/RQ/Celery.

---

## 8.5 Failure behavior

```text
Parser/validation/image-write failure
  → operation=failed
  → safe error code stored
  → source remains pending
  → operation staging removed
  → admin may retry
```

Safe error codes:

```text
unsupported_source_type
source_too_large
source_unreadable
parser_unavailable
parser_timeout
parser_rejected_source
parser_invalid_output
canonical_validation_failed
image_write_failed
worker_lost
cancelled
preparation_failed
```

Never expose:

```text
stack trace
raw parser response
provider request ID
credential
endpoint
filesystem path
native payload
```

---

## 8.6 Retry behavior

Retry allowed only:

```text
source state=pending
latest operation=failed or cancelled
no queued/running operation
```

Retry:

```text
reuse original file
reuse source document row
increment preparation generation
create new queued operation
```

No automatic retry.

---

## 8.7 Cancellation behavior

```text
Queued operation
→ cancel immediately

Running operation
→ set cancel_requested_at
→ increment preparation generation
→ worker exits at next safe check
```

Worker checks cancellation:

```text
before parser call
after parser call
before image write
before DB publish
```

No browser/API force-kill.

---

## 8.8 Stale-worker fencing

Preparation generation blocks late results.

```text
Operation A starts:
generation=1

Admin cancels/retries/deletes:
generation=2

Operation A finishes late:
publish with generation=1

DB rejects stale publish.
Worker deletes its staging files.
```

Worker may publish only when:

```text
source state=pending
AND source generation=operation generation
AND operation status=running
AND cancel_requested_at is null
```

---

# 9. Storage Boundary

```text
.data/
└── lightrag/
    └── domains/
        └── <domain-id>--<instance>/
            ├── source/
            │   └── <source-document-id>/
            │       ├── original/
            │       │   └── source.bin
            │       ├── staging/
            │       │   └── <operation-id>/
            │       │       └── images/
            │       └── prepared/
            │           └── <operation-id>/
            │               └── images/
            ├── workspace/
            └── logs/
```

Ownership:

| Path         | Owner                    | Use                                |
| ------------ | ------------------------ | ---------------------------------- |
| `source/`    | API + preparation worker | Original, staging, prepared images |
| `workspace/` | LightRAG runtime         | Phase 3 runtime state              |
| `logs/`      | Runtime controller       | Runtime logs                       |

Rules:

```text
API/worker access source/ only.

API/worker cannot access workspace/ or logs/.

LightRAG does not mount source/.

Browser sees no storage path.

SourceStore derives all paths.
Caller never supplies path/storage key/folder name.
```

---

# 10. Hard Delete + Domain Delete

## 10.1 Source hard delete

```text
DELETE /api/v1/admin/domains/{domain_id}/sources/{source_id}
```

Required behavior:

```text
lock source
→ verify source belongs to domain
→ queued work: cancel
→ running work: return source_busy
→ state=deleting
→ generation += 1
→ remove entire source folder
→ verify folder absent
→ delete source row
→ cascade blocks/images/operations
→ return 204
```

Delete failure:

```text
source remains deleting
→ no retry
→ no new replacement source action
→ admin repeats DELETE
```

---

## 10.2 Domain hard delete

Phase 3 domain delete must remove all source docs first.

```text
Domain delete
  |
  v
Domain state=deleting
  |
  v
Reject source upload/retry
  |
  v
Cancel queued source work
  |
  v
Running source work?
  -> request cancellation
  -> return source_busy
  -> admin retries domain delete later
  |
  v
Hard-delete every source
  |
  v
Remove runtime/database/workspace/logs
  |
  v
Delete domain row
```

Domain row must not delete while source folders remain.

---

# 11. API Contract

All routes require:

```python
AdminUser = Depends(require_admin)
```

| Method   | Route                                                              | Outcome                               |
| -------- | ------------------------------------------------------------------ | ------------------------------------- |
| `POST`   | `/api/v1/admin/domains/{domain_id}/sources`                        | Upload one source + queue preparation |
| `GET`    | `/api/v1/admin/domains/{domain_id}/sources`                        | List safe source summaries            |
| `GET`    | `/api/v1/admin/domains/{domain_id}/sources/{source_id}`            | Source state/progress summary         |
| `GET`    | `/api/v1/admin/domains/{domain_id}/sources/{source_id}/outline`    | Derived heading outline               |
| `GET`    | `/api/v1/admin/domains/{domain_id}/sources/{source_id}/operations` | Safe preparation history              |
| `POST`   | `/api/v1/admin/domains/{domain_id}/sources/{source_id}/retry`      | Retry failed/cancelled preparation    |
| `POST`   | `/api/v1/admin/domains/{domain_id}/sources/{source_id}/cancel`     | Cancel active preparation             |
| `DELETE` | `/api/v1/admin/domains/{domain_id}/sources/{source_id}`            | Hard delete source                    |

No route for:

```text
member source access
original download
image download
raw parser result
parser config
provider config
parser task status
source overwrite
LightRAG upload/index/status
embedding/vector/graph data
```

Safe source summary returns:

```text
source ID
domain ID
original filename
MIME type
byte size
state
title
page count
prepared timestamp
current/latest safe operation
block/image summary
```

Never returns:

```text
source hash
storage path
parser config
parser endpoint
credential
worker ID
raw parser state
provider task ID
runtime instance ID
```

---

# 12. Reliability + Security Rules

```text
One active queued/running operation per source.

Operation lease expiry:
  cancel requested -> cancelled
  otherwise -> failed: worker_lost

No automatic retry.
No autonomous repair.
No source poller.

Original file path server-derived.
Image path server-derived.
Browser cannot control parser/provider/path/runtime details.

Worker:
  no public port
  no Docker socket
  no LightRAG network access
  source-folder access only
  PostgreSQL access
  parser-provider egress only when Reducto selected

LightRAG:
  does not mount source/
  receives zero Phase 4 API calls.
```

---

# 13. Acceptance Criteria

Phase 4 accepted only when all pass.

## Core source behavior

```text
1. Admin uploads multiple source docs into one domain.
2. Each source gets immutable original file.
3. Same original hash in same domain rejected.
4. Same filename with different content allowed.
5. Source parser profile/reference freezes at upload.
6. Source state becomes pending after accepted upload.
7. One queued preparation operation created.
8. Worker prepares source asynchronously.
9. Prepared source has ordered Markdown blocks.
10. Prepared source may have extracted images.
11. Prepared source remains non-indexed/non-queryable.
12. Admin reads safe source status/history/outline.
```

## Parser contract

```text
13. Docling fixture returns valid PreparedSource.
14. Reducto fixture returns valid PreparedSource.
15. Both produce same block/image contract.
16. No parser-native payload persists or reaches API.
17. Parser credentials/config never reach browser, source DB, normal logs.
```

## Failure, retry, cancellation, delete

```text
18. Failed preparation leaves source pending.
19. Failed/cancelled source retries without duplicate source row/block/image.
20. One active operation max per source.
21. Cancel before publish creates no blocks/images.
22. Stale worker cannot publish after cancel/retry/delete.
23. Worker loss settles safe operation state.
24. Hard delete removes original, staging, prepared files, source rows, blocks, images, operations.
25. Partial delete remains deleting; DELETE retry completes.
26. Domain delete removes all source docs before domain/runtime removal.
```

## Security + boundary

```text
27. Anonymous source routes = 401.
28. Member source routes = 403.
29. Source ID must belong to route domain ID.
30. Browser cannot submit parser/provider/path/runtime controls.
31. API never parses source.
32. Worker has no Docker socket or LightRAG access.
33. LightRAG receives zero Phase 4 document/index/query calls.
34. No archive, restore, revision, local semantic fallback, generic queue framework.
```

---

# 14. Test Gate

## Unit

```text
upload validation
domain ownership check
domain deleting guard
hash duplicate guard
parser profile freeze
path containment
one-active-operation constraint
PreparedSource validator
retry generation increment
queued cancel
running cancel
stale publish rejection
lease-expiry settlement
safe error mapping
hard-delete state behavior
```

## Adapter contract

```text
Docling fixture -> valid PreparedSource
Reducto fixture -> valid PreparedSource

Both:
  same DTO schema
  valid source order
  valid section paths
  supported block/image kinds only
  no parser-native output leak
```

## Integration

```text
admin upload -> queued -> prepared
member route -> 403
anonymous route -> 401
same source hash -> conflict
two different sources -> same domain allowed
failed parse -> pending + failed op
retry -> same source row/original, no duplicate output
cancel -> no publish
hard delete -> DB/files absent
domain delete -> sources absent before domain row gone
```

## Compose smoke test

```text
fresh .data
→ start postgres/migrate/API/controller/source worker
→ create domain
→ upload two sources
→ prepare both
→ inspect safe outlines
→ delete one source
→ verify source folder/rows absent
→ delete domain
→ verify all source folders/rows absent
→ verify no LightRAG document/index call
```

---

# 15. Dependencies + Future Contracts

## Depends on Phase 1

```text
opaque HttpOnly session
require_admin
safe typed errors
request correlation IDs
PostgreSQL + Alembic
```

## Depends on Phase 2

```text
active parser profile
private parser config resolution
secret handling
parser profile revision/reference guard
```

## Depends on Phase 3

```text
domain ID
private runtime instance identity
domain deleting fence
hard-delete lifecycle anchor
source root location
```

## Enables Phase 5

```text
immutable original
prepared source state
ordered SourceBlocks
SourceBlock IDs
Markdown content
page range
section path
SourceImage IDs
safe source delete hook
```

## Enables Phase 6

```text
stable SourceBlock IDs
page/section provenance
figure-image link
safe source summary/outline contract
```

---

# 16. Success Metrics

Phase 4 succeeds when:

```text
Admin can prepare many source files per domain without parser details leaking.

One source row owns one original, one parser snapshot, one operation lifecycle, one prepared output.

Docling/Reducto produce same stored block/image shape.

Failures remain visible/retryable.

Cancellation/deletion cannot publish stale output.

Hard delete leaves no local source resource.

Phase 5 can index ordered blocks without parser-specific logic.

No LightRAG/index/retrieval scope leaks into Phase 4.
```

---

# 17. Final Boundary

```text
Phase 4 delivers:

admin
→ upload many source documents/domain
→ immutable originals
→ trusted parser selection
→ background preparation
→ flat Markdown blocks
→ optional extracted images
→ safe status/outline
→ retry/cancel/hard delete
→ domain-delete source cleanup

Phase 4 excludes:

LightRAG indexing
→ embeddings/vectors/graph
→ retrieval/chat/evidence
→ member source viewer
→ file/image delivery
→ revisions/archive/restore
→ generic async infrastructure
```
