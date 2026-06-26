# Phase 3 — Legacy vs Greenfield Rebuild Architecture Review

Compares legacy `tabesink/context_engine`, branch `v1`, commit `127279b` (`june update`, 2026-06-25) against approved Phase 3 plan.

**Review date:** 2026-06-26  
**Method:** Static source/config review. No Compose/runtime execution.  
**Greenfield state:** Planned only. No Phase 3 impl repo/commit supplied.  
**Scope:** Domain registry, private runtime lifecycle, health, availability, storage, delete, controller boundary. Docs/ingest/chat reviewed only where legacy lifecycle couples to them.

## 1. Executive Assessment

### Greenfield materially better?

**Yes. Strongly.**

Legacy domain lifecycle works, but mixes runtime identity, deployment config, provider config, secrets, state, health, host ports, generated files, archive logic, document cleanup, generic jobs, browser control routing.

Phase 3 splits concerns:

```text
DB registry + domain_operations
→ private controller
→ fixed runtime resources
→ derived health/availability
→ verified hard delete
```

Correct lower-entropy rebuild.

### Core product intent preserved?

**Yes.**

Keep:

```text
admin create
admin start
admin stop
admin inspect safe status
member sees usable domains
one isolated runtime/database/workspace per domain
```

Retire:

```text
manifest as runtime owner
generated Compose/domain.env
host ports
browser-direct control-plane access
archive/restore
default domain
regenerate/apply-provider-config
generic operation jobs
runtime config snapshots
document purge inside domain delete
```

### Highest-risk gaps before Phase 3 acceptance

| Risk | Why | Required action |
|---|---|---|
| P3 runtime compatibility unproven | Legacy start requires generated provider/runtime config. P3 requires provider-free empty LightRAG health. | Pin upstream image. Run real empty-runtime smoke test first. |
| Hard-delete gap | Legacy removes manifest/archive root. No verified stop/remove + DB drop transaction. | Build deleting/fencing/remove verification before public DELETE. |
| Privilege boundary | Legacy browser client targets deployment-control directly; same broad app serves privileged routes. | Build separate private controller. Browser never targets it. |
| State duplication | Manifest + DB mirror + generated Compose/env drift. | DB only canonical facts. Controller derives runtime artifacts. |
| Stale actions | Legacy ID-only resources. No private instance ID/control generation. | Add runtime_instance_id + generation + one running op constraint. |
| Secret leak | Legacy writes provider secrets + Postgres password into `domain.env`. | P3 creates no domain env/config artifact. |

### Verdict

Phase 3 plan correct. Legacy cannot be ported piecemeal. Rebuild lifecycle vertical slice clean.

No P3 acceptance yet. Greenfield code absent.

---

## 2. Phase Contract Extraction

### Phase success

```text
Admin creates empty domain with embedding profile reference.
Controller provisions empty private workspace/log root + runtime DB.
Admin starts healthy private runtime.
Member sees available domain only.
Admin stops runtime.
Admin hard-deletes every domain resource.
Same public ID later creates new isolated runtime instance.
```

### Phase failure

```text
Any browser/API route can reach Docker/runtime directly.
Runtime config/secrets copied into domain artifacts.
Domain state/availability/health stored as conflicting facts.
Delete returns success before container/DB/root/rows absent.
Old lifecycle action touches re-created public ID.
Provider HTTP called.
```

### Explicitly not required

```text
browser UI
documents
uploads
parser execution
source artifacts
ingestion/indexing
retrieval/evidence/chat
queues/workers/pollers
runtime log UI
archive/restore
provider execution
legacy migration
```

### Phase contract matrix

| Contract | P3 requirement | Legacy status | Decision |
|---|---|---|---|
| Canonical domain owner | Application DB | Manifest service primary; DB mirror secondary | Rebuild |
| Stable state | stopped/running/deleting | configured/running/running_unverified/unhealthy/error + DB state + boolean health | Simplify |
| Work state | domain_operations only | Generic jobs/operations with upload stages | Rebuild |
| Health | Timestamp + safe failure code | Persisted status + `is_healthy` + reachability | Simplify |
| Availability | Derived server-side | Multiple registries/read paths | Rebuild |
| Runtime identity | Public ID + private instance UUID | Public domain ID derives paths/container/DB/user | Rebuild |
| Runtime networking | No published runtime port | Host port per domain | Retire |
| Runtime config | Fixed controller-derived config | Generated Compose + `domain.env` + provider snapshots | Retire |
| Provider config | Phase 2 sole owner; no provider call | Create/start resolves profiles/secrets | Rebuild |
| Storage root | `<id>--<instance>/workspace,logs` | `<id>/inputs,rag_storage,artifacts,logs,domain.env` | Rebuild |
| Delete | Hard delete, row absence terminal | Archive/deleted root + DB deleted row + document purge | Rebuild |
| Recovery | Bounded on-access inspect | Generic operation records, no instance fence | Rebuild |

---

## 3. Legacy Phase PRD — Reconstructed from Implementation

### Purpose

Admin creates/manages named LightRAG domain deployments. Each domain gets generated runtime config, host port, workspace folders, per-domain Postgres identity/database, manifest entry, DB mirror row.

### Primary actors

| Actor | Legacy affordance |
|---|---|
| Admin | Create/list/start/stop/delete; regenerate; apply provider config; diagnostics; purge-related flows |
| Member | List public domains; access proxy graph routes when registry says available |
| Deployment-control app | Runs same FastAPI app with Docker socket |
| API app | Also serves domain/admin routes |
| Worker/poller | Shares domain artifacts and lifecycle context |

### Actual legacy create flow

```text
POST /admin/lightrag-domains
→ require_admin
→ generic JobRepository operation
→ ensure paths under .data/lightrag/domains/<domain-id>
→ resolve embedding profile
→ construct runtime snapshots/URLs/host port/service/container/DB identity
→ provision Postgres role/database/extensions
→ write domain.env with DB/provider/runtime config
→ write domains JSON manifest
→ generate domain Compose file
→ DB mirror row: configuring/configured
→ audit record
```

### Actual legacy start flow

```text
POST /admin/lightrag-domains/{id}/start
→ generic operation
→ provider readiness check
→ host-port conflict check
→ provision Postgres again
→ rewrite domain.env
→ rewrite generated Compose
→ docker compose build
→ docker compose up -d <service>
→ bounded health probe
→ manifest status/health mutation
→ DB mirror running/failed mutation
```

### Actual legacy stop flow

```text
POST /admin/lightrag-domains/{id}/stop
→ generic operation
→ docker compose stop <service>
→ container remains stopped
→ DB mirror stopped/failed
```

### Actual legacy delete flow

```text
DELETE /admin/lightrag-domains/{id}
→ generic operation
→ DB mark_archiving
→ service.remove
→ manifest removal
→ generated Compose rewrite
→ archive root or optional filesystem removal
→ document/job/artifact purge
→ DB mark_deleted
→ audit event "lightrag.domain.archived"
```

### Legacy data/state ownership

| Store | Legacy use | Problem |
|---|---|---|
| `lightrag_domains` JSON manifest | Domain service list/get/update; full runtime object | Runtime source of truth outside DB |
| `lightrag_domains` DB row | UI/read model, state, health, metadata | Mirrors manifest; stores desired manifest again |
| Generated Compose file | Dynamic runtime deployment spec | Derived mutable config |
| `domain.env` | DB, provider, model, retrieval runtime config | Persistent plaintext secret/config file |
| `.data/lightrag/domains/<id>` | Inputs/storage/artifacts/logs | Public ID only; no instance fence |
| `.data/lightrag/deleted` | Archive destination | Contradicts hard-delete product |
| Generic jobs/operations | Lifecycle history/status | Wrong domain vocabulary/stages; no focused lock |
| Per-domain Postgres DB/user | LightRAG storage | Provision path present; deprovision unproven |

### Legacy strengths worth keeping

| Legacy behavior | Keep? | Greenfield shape |
|---|---|---|
| Server-side `require_admin` lifecycle gate | Yes | Phase 1 unchanged |
| Domain ID validation | Yes | Tighter public ID rule |
| Per-domain workspace/database isolation intent | Yes | Instance-scoped controller ownership |
| Bounded health probe after start | Yes | Controller health probe |
| Safe member domain list intent | Yes | `DomainAvailabilityResolver` |
| Request/audit identifiers | Yes | `domain_operations.request_id`, safe audit only |
| Default registry flow | No | No default domain in P3 |

---

## 4. Product and Functional Parity Matrix

| Workflow | Legacy behavior | P3 design | Classification | Required action |
|---|---|---|---|---|
| Create domain | Admin submits ID, display, host port, embedding profile, default flag | Admin submits ID, display, embedding profile only | Intentional improvement | Remove host port/default fields |
| Empty storage provision | Creates inputs/rag_storage/artifacts/logs + DB/user | Creates workspace/log root + DB only | Intentional improvement | No document/artifact roots in P3 |
| Embedding config | Full embedding snapshot persisted in manifest/DB metadata | Only `embedding_profile_id` stored | Intentional improvement | Resolve privately; discard result |
| Provider validation | Start checks provider readiness; writes secrets | Create validates resolver locally; no provider HTTP | Intentional improvement | Prove provider-free LightRAG bootstrap |
| Start runtime | Build/up generated Compose; host port published | Controller starts fixed pinned container; no host port | Intentional improvement | Private controller only |
| Stop runtime | `docker compose stop`; stopped container remains | Stop + remove container | Intentional improvement | Preserve only root/DB |
| Runtime health | Status strings + bool health across manifest/DB | Observation timestamp + safe failure code | Intentional improvement | One health mapping |
| Member list | Public list derived by legacy read service/registry | List derived available domains only | Intentional improvement | Safe fields only |
| Admin status | Includes host/service/runtime data; optional reachability | Safe state/health/operation summary | Intentional improvement | No runtime identity/path/DB URL |
| Delete | Archive default; optional permanent delete; document purge | Irreversible hard delete of empty domain | Intentional improvement | Verify every resource absent before 204 |
| Delete retry | Not clear; archive + DB deleted state | `deleting` + retry same DELETE | Intentional improvement | Add fence/operation result |
| ID reuse | Path/container/DB derived from public ID | New runtime instance per re-create | Intentional improvement | Mandatory instance UUID |
| Lifecycle history | Generic job rows with upload stages | `domain_operations` only | Intentional improvement | No generic framework |
| Regenerate/recreate | Legacy route | Not present | Legacy debt retired | Do not port |
| Apply provider config | Legacy route rewrites env | Not present | Legacy debt retired | Resolver later reads current private config |
| Archive/restore | Archive root / optional permanent switch | Not present | Legacy debt retired | No archive root |
| Runtime diagnostics UI | Admin reads redacted log tails | Not present | Deferred by design | Later operational phase only |
| Document purge | Delete cancels/purges doc data | Not P3 | Deferred by design | Phase 4+ delete saga extends safely |
| Browser lifecycle UI | Exists legacy | Not P3 | Deferred by design | API/curl/tests only |

---

## 5. Architecture Comparison

| Layer | Legacy | P3 target | Better? | Reason |
|---|---|---|---|---|
| Browser control | Browser calls configurable deployment-control base | Browser calls only app API | Better | No direct privileged endpoint |
| API/controller | Same FastAPI app route set runs normal + socket-enabled control process | Separate narrow controller app | Better | Privilege boundary real |
| Controller auth | User session/Bearer token reaches control app | Internal token + private network | Better | Browser auth not controller auth |
| Docker access | Deployment-control mounts socket; config evidence for API socket conflicts | Controller alone socket mount | Better | Least privilege |
| Registry | JSON manifest service | Postgres `domains` | Better | Transactional lock/fence possible |
| DB read model | Mirrors desired manifest + host/service metadata | Canonical stable facts only | Better | No mirror drift |
| Runtime spec | Generated Compose file | Fixed controller code | Better | No generated config artifact |
| Runtime env | `domain.env` stores DB/provider/runtime values | No domain env | Better | Removes secret/config persistence |
| Identity | `domain_id` drives root/container/DB/user | ID + private instance UUID | Better | Safe reuse/stale isolation |
| State | Multiple state strings, health bool, DB state | 3 stable states + operation + health observation | Better | Lower state entropy |
| Operations | Generic JobRepository; `register_upload`/`push_to_lightrag` stages | Domain-specific table/unique running index | Better | Correct vocabulary + exclusivity |
| Start | Provider-ready required + Compose build/up | Provider-free health bootstrap | Better | Correct phase boundary |
| Networking | Host ports, base URLs, network aliases | Internal runtime network, no host port | Better | No bypass surface/port conflicts |
| Storage | Inputs/artifacts/rag storage/logs/archive | Workspace/log root only | Better | P3 owns empty runtime only |
| Stop | Stop container | Stop/remove container | Better | No stopped runtime drift |
| Delete | Archive/purge/mirror state; DB drop unproven | Delete saga → verified absence → row absence | Better | Correct irreversible contract |
| Observability | Raw-ish internal metadata/log diagnostics available | Safe operation history/status only | Better for P3 | Runtime log UI deferred |
| Recovery | Manifest/DB/manual ops drift; no instance fence | On-access bounded inspect + generation guard | Better | Minimal recovery model |

---

## 6. Findings

### P3-001 — Lifecycle privilege boundary is browser-shaped, not private-controller-shaped

**Priority:** Blocker  
**Classification:** Architecture regression — legacy  
**Phase impact:** Blocks Phase 3 security/architecture gate.

**Legacy evidence**

```text
client/src/lib/api/knowledge-graph-admin.ts
  resolveDeployControlBase()
  NEXT_PUBLIC_LIGHTRAG_DEPLOY_CONTROL_URL
  requestWithBase(... Authorization Bearer + cookies)

docker-compose.yml
  deployment-control starts app.main:create_app
  Docker socket mount
  same FastAPI app route set

app/main.py
  mounts lightrag + lightrag_admin routers in same app factory
```

**Why bad**

```text
Browser needs deployment-control URL.
Unset → lifecycle request hits normal API lacking privileged runtime path.
Set/expose → browser reaches Docker-privileged API process.
Same app surface runs public/application routes + lifecycle routes.
No private API→controller auth contract.
```

**Lean fix**

```text
Public API:
  require_admin
  DomainLifecycleService
  DomainControllerClient

Private controller:
  internal-only DNS
  no published host port
  Docker socket only here
  fixed action DTO
  DOMAIN_CONTROLLER_AUTH_TOKEN
```

**Do not**

```text
Publish controller port.
Expose NEXT_PUBLIC_DOMAIN_CONTROL_URL.
Mount Docker socket in API.
Reuse broad app.main route set for controller.
```

---

### P3-002 — Manifest + DB mirror + generated runtime artifacts create domain drift

**Priority:** High  
**Classification:** Architecture regression — legacy  
**Phase impact:** Required before Phase 3 acceptance.

**Legacy evidence**

```text
app/lightrag_deploy/manifest.py
  DomainManifestStore read-modify-write JSON
  atomic file replace only; no operation lock

app/storage/tables.py
  LightRAGDomainRow state, health_status, error_message, metadata

app/api/routes/lightrag_admin.py
  metadata stores host_port, service_name, desired_manifest, provider_artifact
  _domain_from_db_desired_state rehydrates manifest from DB metadata

app/lightrag_deploy/compose.py
  generated Compose and generated domain.env
```

**Why bad**

```text
Manifest owns service lifecycle.
DB mirrors desired manifest and UI state.
Generated Compose/env becomes third runtime representation.
Any partial failure → disagreement.
No DB row lock covers manifest file + Docker + filesystem.
```

**Lean fix**

```text
domains table = only canonical domain fact store.
domain_operations = only lifecycle work store.
Controller derives resource names/config from ID + instance UUID.
No manifest.
No generated Compose.
No generated env.
```

**Do not**

```text
Keep manifest "for backup".
Store desired controller payload JSON.
Mirror runtime config in domain metadata.
```

---

### P3-003 — Domain env file persists provider secrets and runtime DB password

**Priority:** Blocker  
**Classification:** Architecture regression — legacy  
**Phase impact:** Blocks Phase 3 security gate.

**Legacy evidence**

```text
app/lightrag_deploy/compose.py
  write_domain_env()
  provider_secrets appended to file
  POSTGRES_PASSWORD appended
  runtime/provider/retrieval settings appended

app/lightrag_deploy/service.py
  create/start call _write_domain_env()
```

**Why bad**

```text
Secret-bearing file stays in domain root.
Shared runtime volume/backups/support copy can capture secrets.
Phase 2 config owner violated.
Runtime config drifts from trusted resolver.
```

**Lean fix**

```text
Phase 3 controller writes no domain.env.
Phase 3 runtime gets no provider credential.
P3 uses health-only bootstrap.
Later Phase 5/7 pass resolved secret only at private adapter call boundary.
```

**Do not**

```text
Use encrypted domain.env.
Mount provider config "read-only".
Store provider snapshots to avoid resolver calls.
```

---

### P3-004 — Legacy state model mixes lifecycle, health, work, failure, availability

**Priority:** High  
**Classification:** Unnecessary complexity — legacy  
**Phase impact:** Required before Phase 3 acceptance.

**Legacy evidence**

```text
app/lightrag_deploy/models.py
  status: configured/running/running_unverified/unhealthy/error...
  is_healthy bool
  is_default bool

app/storage/tables.py
  state
  health_status
  error_message
  metadata

app/api/routes/lightrag_admin.py
  generic operation rows
```

**Why bad**

```text
"running" can mean container/runtime status or DB state.
Health duplicated as string + bool.
Failure can become durable domain identity.
Availability not one derived rule.
Operation status lives generic job subsystem.
```

**Lean fix**

```text
domains.state:
  stopped | running | deleting

domain_operations:
  create | start | stop | delete
  running | succeeded | failed

health:
  last_health_checked_at
  last_health_failure_code

available:
  state == running
  AND no running op
  AND fresh healthy observation
```

**Do not**

```text
Add provisioning/starting/stopping/failed/archive/available states.
Persist health enum.
Persist availability.
```

---

### P3-005 — Generic operation records do not fence conflicting lifecycle work

**Priority:** High  
**Classification:** Incomplete migration / concurrency gap — legacy  
**Phase impact:** Required before Phase 3 acceptance.

**Legacy evidence**

```text
app/api/routes/lightrag_admin.py
  _start_domain_operation()
  JobRepository.create_operation()
  stages "register_upload", "push_to_lightrag"

No inspected partial unique constraint:
  one running lifecycle op per domain

No private runtime_instance_id.
No control_generation guarded finalizer.
```

**Why bad**

```text
Concurrent start/stop/delete can overlap.
Old completion can overwrite newer DB/manifest fact.
Public ID reuse can target same path/container/DB name.
Generic upload stages obscure lifecycle outcome.
```

**Lean fix**

```text
domains.runtime_instance_id UUID.
domains.control_generation integer.
domain_operations domain-specific table.
Partial unique index:
  one running op/domain.

Every controller call:
  lock row
  increment generation
  create operation
  send id + instance + op + generation
  guarded finalizer
```

**Do not**

```text
Add queue/event bus/retry worker.
Use generic jobs framework "temporarily".
Use domain ID alone as runtime target.
```

---

### P3-006 — Legacy delete is archive/purge behavior, not verified hard delete

**Priority:** Blocker  
**Classification:** Functional/architecture regression — legacy  
**Phase impact:** Blocks Phase 3 acceptance.

**Legacy evidence**

```text
app/api/routes/lightrag_admin.py: remove_domain()
  mark_archiving()
  service.remove()
  _purge_domain_documents()
  mark_deleted()
  audit event "lightrag.domain.archived"

app/lightrag_deploy/models.py
  LightRAGDomainRemoveResponse.archived
  archive_path
  permanent

app/lightrag_deploy/settings.py / .env.example
  deleted root
  archive/permanent-delete controls

app/lightrag_deploy/postgres_provisioner.py
  provision_domain() exists.
  No DB-drop path found in inspected provisioner/remove flow.
```

**Why bad**

```text
Success can mean archive/DB soft-state, not resource absence.
Delete path does not prove container absent before root mutation.
Runtime DB cleanup unproven.
Operation history remains generic job data.
Public ID reuse can collide with old resources.
```

**Lean fix**

```text
stopped|running
→ deleting + delete op
→ controller remove:
   stop/remove matching container
   terminate DB connections
   drop matching DB
   remove matching root
   verify all absent
→ delete domains row
→ cascade domain_operations
→ 204
```

**Do not**

```text
Keep archive switch.
Return archive path.
Return 204 before resource absence proof.
Delete DB row first.
```

---

### P3-007 — Public ID and host port leak runtime topology into browser/API

**Priority:** High  
**Classification:** Architecture regression — legacy  
**Phase impact:** Required before Phase 3 acceptance.

**Legacy evidence**

```text
app/lightrag_deploy/models.py
  create request accepts host_port and make_default
  domain stores host_port/base_url/host_base_url/container_base_url/container_name/service_name

app/lightrag_deploy/paths.py
  root = domains_root / domain_id

app/lightrag_deploy/compose.py
  publishes host:host_port:container_port

client/src/lib/api/knowledge-graph-admin.ts
  maps port, host_port, service, health, embedding to browser model
```

**Why bad**

```text
User-visible ID controls runtime resource identity.
Host-port allocation/collision becomes product behavior.
Browser learns deployment topology.
Old ID reuse can hit old root/container/DB.
```

**Lean fix**

```text
Browser:
  id, displayName, embeddingProfileId only.

DB private:
  runtime_instance_id, control_generation.

Controller:
  derives root/container/DB/network internally.
  no host-published port.
```

**Do not**

```text
Expose base URL, service name, host port, container ID, DB name, paths.
Accept caller runtime fields.
```

---

### P3-008 — Legacy start cannot prove P3 provider-free empty runtime

**Priority:** High  
**Classification:** Missing Phase 3 compatibility evidence  
**Phase impact:** Blocks Phase 3 build start.

**Legacy evidence**

```text
Legacy create/start resolves embedding/LLM/provider state.
Legacy writes provider/runtime config to domain.env.
Legacy start health probe runs only after this configuration path.
```

**Why it matters**

```text
P3 bans provider secret, provider HTTP, domain.env, runtime model config.
LightRAG image may still require config before health endpoint works.
Plan correct only if pinned upstream revision supports empty health-only bootstrap.
```

**Lean fix**

```text
Before schema/controller:
  pin exact upstream image digest
  fresh workspace
  fresh empty DB
  no provider config
  start private runtime
  GET fixed private /health
  stop/remove
```

**Do not**

```text
Add fake API key.
Call provider during start.
Patch upstream just to fake readiness.
```

---

### P3-009 — Legacy lifecycle API carries future/document/runtime-log scope into P3

**Priority:** Medium  
**Classification:** Unnecessary complexity — legacy; deferred by P3  
**Phase impact:** Retire/defer deliberately.

**Legacy evidence**

```text
/admin/lightrag-domains:
  regenerate
  apply-provider-config
  diagnostics
  purge/preview patterns

delete:
  document/job/artifact cleanup
```

**Decision**

```text
P3 keeps:
  create/list/read/status/start/stop/delete/operations

P3 excludes:
  docs/jobs/artifacts
  regenerate
  apply-provider-config
  runtime diagnostics/log UI
  purge preview
  archive/restore
```

**Why**

```text
P3 proves empty runtime lifecycle only.
Forward-loading documents/ingest makes delete/state model unstable.
```

---

### P3-010 — Runtime configuration evidence conflicts inside legacy deployment documentation/config

**Priority:** Medium  
**Classification:** Contradiction  
**Phase impact:** Must resolve before any legacy-based migration.

**Evidence**

```text
docker-compose source rendering:
  deployment-control has Docker socket.
  API rendered config appears socket-free.

Raw branch Compose:
  API socket state/config differs from rendered view evidence.

README/documentation previously states normal API has no socket.
```

**Risk**

```text
Cannot trust docs/HTML alone for privilege boundary.
Deployment may be safer or riskier than expected.
```

**Lean fix**

```text
P3 Compose test asserts:
  API no socket
  controller only socket
  controller no host port
  runtime no host port
```

---

## 7. Unnecessary Complexity to Remove

| Legacy artifact | Why remove | P3 replacement |
|---|---|---|
| `domains.json` manifest | Duplicate runtime owner | `domains` DB table |
| `desired_manifest` DB metadata | Manifest mirror | Typed domain columns |
| Generated Compose file | Mutable deployment copy | Fixed controller Docker API |
| `domain.env` | Secret/config persistence | None |
| Host-port allocator/conflict paths | Runtime topology becomes user concern | Private network/no ports |
| `base_url`, service/container names in DTO | Leaks topology | No public runtime identity |
| `is_default` domain flag | Not required for availability | Explicit future selection |
| `status` string zoo | State entropy | 3 stable states |
| `is_healthy` bool + health string | Duplicate observation | timestamp + safe code |
| Generic `JobRepository` lifecycle ops | Wrong model/stages | `domain_operations` |
| `regenerate` | Extra lifecycle branch | Stop/start only |
| `apply-provider-config` | Env rewrite/config sync ceremony | Resolver at private runtime boundary later |
| Archive/deleted root | Contradicts hard delete | No archive |
| Permanent-delete flag | Two deletion models | One hard delete |
| Domain diagnostics log tail | Not Phase 3 | Later admin ops phase |
| Document/job purge inside domain delete | Documents absent P3 | Phase 4+ extends delete contract |
| Per-domain DB users/password persistence | Extra secret identity | One controller-held DB role |
| Browser deployment-control URL | Privilege boundary leak | API-to-controller internal client |

### Keep, move, or narrow

| Legacy piece | P3 treatment |
|---|---|
| Domain ID validation | Keep; hyphen only |
| Per-domain DB | Keep; controller derives name |
| Per-domain workspace/log boundary | Keep; instance-scoped |
| Post-start bounded health probe | Keep; controller only |
| `require_admin` | Keep Phase 1 contract |
| Request/audit ID | Keep safe fields only |
| Provider resolver | Keep Phase 2 only; no P3 runtime use |
| Runtime logs | Keep filesystem location; no UI/API in P3 |

---

## 8. Cross-Phase Compatibility

| Check | Result | Required action |
|---|---|---|
| Phase 1 authz preserved | Pass — plan explicitly keeps `require_admin` | Implement integration 401/403 tests |
| Phase 2 config ownership preserved | Conditional | Store embedding profile ID only; resolver validation only |
| One canonical owner/domain | Pass in plan; fail legacy | DB registry only |
| One canonical lifecycle operation model | Pass in plan; fail legacy | Domain-specific table + unique running constraint |
| P3 works without documents | Pass in plan | No document tables/roots/routes |
| P3 works without provider execution | Conditional | Prove empty LightRAG health |
| P4 document intake enabled safely | Conditional | Future P4 must extend delete saga, not replace P3 owner |
| P5 indexing enabled safely | Conditional | Preserve instance/generation fence around ingest |
| P7 retrieval/chat enabled safely | Conditional | Use DomainAvailabilityResolver only |
| Later admin UI enabled safely | Pass | UI consumes safe P3 API; never controller |

### P3 → P4/P5 hard handoff

```text
P3 owns:
  domain ID
  runtime instance ID
  embedding profile reference
  lifecycle state
  availability
  hard-delete fence

P4/P5 may add:
  documents/source/artifacts/ingest

P4/P5 must not:
  add second domain registry
  expose runtime URL
  change runtime instance identity
  make deleted domain ready
  bypass delete fence
  write provider secrets into runtime root
```

---

## 9. Cutover Readiness

### Safe to replace now — after P3 implementation

```text
Admin domain create/start/stop/status/delete API.
Member safe available-domain list.
Private runtime workspace/database isolation.
Empty domain health observation.
Embedding-profile reference guard.
```

### Must complete before Phase 3 acceptance

```text
1. Phase 1 opaque session + require_admin implemented/tested.
2. Phase 2 TrustedRuntimeResolver + embedding profiles implemented/tested.
3. Exact LightRAG image pinned.
4. Provider-free empty runtime health smoke test passes.
5. 0003 migration:
   domains + domain_operations + constraints/indexes.
6. API has no Docker socket/data root mount.
7. Private controller is separate service, token-authenticated, no host port.
8. Runtime no host port; only instance-scoped mounts.
9. One-active-operation lock + instance/generation fence.
10. Stop removes container.
11. DELETE verifies container/DB/root/DB rows/op rows absent before 204.
12. Recreate same ID proves old action cannot touch new instance.
13. OpenAPI/API payload proves no topology/secret/private instance fields.
```

### Must complete before Phase 4/5

```text
1. Extend hard-delete saga for document/source/artifact/ingest resources.
2. Add delete fence consumed by jobs/workers.
3. Define canonical document owner.
4. Confirm runtime secret delivery without domain.env.
5. Confirm per-domain DB cleanup remains controller-owned.
```

### Correctly deferred

```text
browser UI
document ingestion
queue/worker
poller
runtime logs UI
archive/restore
provider connectivity test
provider execution
retrieval/chat
multi-host orchestration
```

### Legacy behavior deliberately retired

```text
domain manifest JSON
generated Compose
generated domain.env
host ports
runtime base URLs in browser
default domain
regenerate
apply provider config
archive/permanent-delete toggle
generic job lifecycle records
runtime diagnostics endpoint
document purge inside Phase 3 delete
```

---

## 10. Lean Ordered Remediation Plan

| Order | Work | Why now | Acceptance |
|---:|---|---|---|
| 0 | Pin exact upstream LightRAG image; empty-runtime smoke test | Removes biggest P3 unknown | No provider config/network; private `/health`; stop/remove works |
| 1 | Add P3 schema | Establish one canonical owner/fence | `domains`, `domain_operations`, profile FK guard, indexes |
| 2 | Implement naming policy | Prevent stale/reused-ID collision | Same ID+instance deterministic; different instance isolated |
| 3 | Implement private controller | Move Docker/data privilege out API/browser | Token required; fixed routes/actions only; no host port |
| 4 | Implement create/read/operations | Make empty lifecycle visible safely | Create=stopped; DB/root/DB provision; safe DTO |
| 5 | Implement start/status/availability | Prove healthy private runtime only | Member sees only running/no-op/fresh healthy |
| 6 | Implement stop/delete/reconcile | Finish lifecycle correctness | Stop removes container; delete verified hard removal; retry/fence |
| 7 | Contract/tests/docs | Prevent regression | Unit/integration/Compose/OpenAPI/security tests green |

### Do not add during remediation

```text
Redis
RQ
status poller
generic job engine
domain manifest
Compose generator
domain.env
archive
provider SDK
browser UI
runtime logs UI
Kubernetes
```

---

## 11. Final Phase Verdict

### Selected phase

Phase 3 — Knowledge Domains and Private Runtime Lifecycle.

### Is greenfield materially better than legacy?

**Yes.**

Legacy runtime lifecycle has useful functionality, but wrong ownership/privilege/storage/delete shape. P3 preserves useful capability, removes drift/security/debt.

### Does it preserve correct phase-level product intent?

**Yes.**

P3 correctly keeps empty domain lifecycle only. It does not pull document, ingest, retrieval, chat, provider execution, UI into current phase.

### Does it pass approved acceptance gate?

**Fail — planned, not implemented.**

Main unknown: provider-free empty LightRAG health bootstrap.

### Safe to proceed to next phase?

**No.**

Proceed only after:

```text
private controller works
empty runtime smoke passes
hard delete proves resource absence
instance/generation fencing passes
API/OpenAPI/security test gate passes
```

### Highest-risk gaps

1. Legacy domain env persists secrets/DB password.
2. Legacy delete not verified hard delete; DB/container cleanup incomplete/unproven.
3. Legacy browser/control-plane boundary unsafe/unusable for remote admins.
4. Legacy manifest/DB/generated config drift.
5. Legacy no instance/generation fence.

### Legacy behavior correctly retired

1. Manifest/Compose/domain.env runtime deployment model.
2. Host-port/base-url/default-domain product surface.
3. Archive/restore/permanent-delete variants.
4. Regenerate/apply-provider-config.
5. Generic upload-job lifecycle records.

### Minimum path to Phase 3 acceptance

1. Prove pinned upstream LightRAG empty provider-free health lifecycle.
2. Build DB registry + domain operations + private controller + instance fence.
3. Build hard delete verified container/DB/root/row absence.
4. Pass role, network, stale-action, delete-retry, Compose smoke tests.
