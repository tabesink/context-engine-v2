# Phase 3 Architecture Diagrams — Junior Dev Guide

ASCII maps for Phase 3. Canonical detail: [`ce-p3-knowledge-domains-runtime-lifecycle.md`](../ce-p3-knowledge-domains-runtime-lifecycle.md).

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
      |  Phase 2 config    |
      |  Phase 3 domains  |
      +-------------------+
         |            |
         v            v
  +-----------+  +----------------------+
  | PostgreSQL|  | Domain Lifecycle     |
  | domains   |  | Controller (private) |
  | domain_   |  | Docker socket        |
  | operations|  | .data mount          |
  +-----------+  +----------------------+
         ^                    |
         |                    v
         |         +----------------------+
         |         | ce-lr-<id>-<fp>      |
         |         | one per started      |
         |         | domain, no host port |
         |         +----------------------+
         |                    |
         +--------------------+
              per-instance DB
              ce_lr_<fingerprint>
```

**Explain:** Phase 3 = empty LightRAG runtime per domain. Admin create/start/stop/hard-delete via API. Member sees available domains only. No docs, ingest, chat, browser UI. API never touches Docker socket.

**Phase 3 proof chain:**

```
admin login
    -> POST domain (id + displayName + embeddingProfileId)
    -> controller ensure workspace + empty DB
    -> POST start
    -> controller start container + private /health OK
    -> domain state=running, available=true
member login
    -> GET /api/v1/domains = one available domain
admin stop
    -> container removed, state=stopped
    -> member list empty
admin DELETE (hard delete)
    -> container gone, DB dropped, workspace deleted
    -> domain row gone, operations gone
    -> same ID may create again (new runtime_instance_id)
```

---

## 2. Phase boundary — in vs out

```
  IN (Phase 3)                    OUT (later phases)
  -------------------------       -------------------------
  domain registry (PostgreSQL)    document upload
  create / start / stop / delete  parser execution
  empty LightRAG container        ingestion / indexing
  private HTTP health probe         retrieval / chat
  member available-domain list    LightRAG doc APIs
  domain_operations audit rows      SSE / workers / poller
  hard delete (204, row gone)       archive / restore
                                    repair / recreate buttons
                                    provider calls at runtime
```

**Explain:** Phase 3 proves lifecycle + isolation. Empty runtime boots health-only — no provider network call. Phase 5 owns model handoff for real indexing.

---

## 3. Docker startup — four static services + dynamic runtimes

```
  docker compose up --build
           |
           v
  +------------------+
  |    postgres      |  app DB + per-instance ce_lr_* DBs
  |  (no host port)  |
  +--------+---------+
           | healthy
           v
  +------------------+
  |     migrate      |  alembic upgrade head
  |  (runs once)     |  0001 + 0002 + 0003
  +--------+---------+
           | success
           v
  +------------------+       +------------------------+
  |       api        |       |   domain-controller    |
  |  :8010 (dev)     | ----> |   no host port         |
  |  NO docker.sock  | token |   HAS docker.sock      |
  |  NO .data mount  |       |   HAS .data mount      |
  +------------------+       +------------------------+
                                       |
                                       v (on admin start)
                             +------------------------+
                             | ce-lr-<id>-<fingerprint>|
                             | no host port           |
                             | private runtime net    |
                             +------------------------+
```

**Explain:** Compose lists 4 services only. Per-domain LightRAG containers created dynamically by controller — never in root compose.yml. API has no Docker privilege.

**New `.env` (Phase 3 adds):**

```
CONTEXT_DATA_ROOT=./.data
DOMAIN_CONTROLLER_AUTH_TOKEN=<long random>
DOMAIN_CONTROL_URL=http://domain-controller:8020
DOMAIN_LIFECYCLE_TIMEOUT_SECONDS=90
DOMAIN_RUNTIME_HEALTH_TIMEOUT_SECONDS=5
DOMAIN_STATUS_FRESH_SECONDS=15
LIGHTRAG_RUNTIME_IMAGE=context-engine-lightrag:approved-pin
LIGHTRAG_RUNTIME_CONTAINER_PORT=9621
LIGHTRAG_RUNTIME_HEALTH_PATH=/health
LIGHTRAG_RUNTIME_DATABASE_URL=postgresql://...   # controller only
```

**NOT in `.env`:** host ports per domain, LightRAG base URLs, provider API keys, domain.env paths.

---

## 4. Network topology — three layers, one privilege hole

```
  browser / curl
       |
       v  (public/app network)
  +------------------+
  | Context Engine   |
  | API              |
  +--------+---------+
           |
           v  (control network — internal only)
  +------------------+
  | domain-controller|  <-- ONLY place with docker.sock
  +--------+---------+
           |
           v  (private runtime network)
  +------------------+     +------------------+
  | ce-lr-a-fp1      |     | ce-lr-b-fp2      |
  +--------+---------+     +------------------+
           |
           v  (storage network)
  +------------------+
  | postgres         |
  +------------------+
```

**Explain:** Browser never reaches LightRAG, controller, Docker, `.data`, or per-instance DB URL. Controller trusts `DOMAIN_CONTROLLER_AUTH_TOKEN` only — no user session. API authorizes admin; controller executes fixed commands.

**Why controller exists:**

```
API + docker.sock  =  API compromise -> host takeover
API -> controller  =  narrow fixed actions only
                     provision | start | stop | remove | inspect
```

---

## 5. Code layers — who owns what

```
  HTTP request
       |
       v
  +------------------+     +---------------------------+
  | api/v1/          | --> | DomainLifecycleService    |
  | admin_domains.py |     | fence state, orchestrate    |
  | domains.py       |     | domain_operations rows      |
  +------------------+     +---------------------------+
       ^                              |
       |                              v
  require_admin /              +---------------------------+
  CurrentUser                  | DomainControllerClient    |
                               | token + request ID only   |
                               +---------------------------+
                                          |
                                          v (internal HTTP)
                               +---------------------------+
                               | DomainRuntimeController   |
                               | docker, paths, health     |
                               +---------------------------+
                                          |
                               +---------------------------+
                               | DomainRepository          |
                               | DomainOperationRepository |
                               +---------------------------+

  member GET /domains
       |
       v
  +---------------------------+
  | DomainAvailabilityResolver|  <-- single owner of "available"
  +---------------------------+
```

**Explain:** Route = HTTP in/out. LifecycleService = DB state + orchestration. ControllerClient = internal calls, safe DTO mapping. Controller = Docker + paths + health — never reads app DB or decrypts secrets. AvailabilityResolver = member eligibility only.

**Bad:**

```
route -> docker socket              (NO)
route -> write .data                (NO)
route -> domain.env                 (NO)
route -> decrypt provider key       (NO)
controller -> users/domains tables  (NO)
member route -> controller URL      (NO)
container running = available       (NO — need HTTP health + no active op)
persist available column            (NO — derive in resolver)
```

**Good:**

```
route -> DomainLifecycleService -> DomainControllerClient -> controller
member -> DomainAvailabilityResolver -> safe domain list
create -> TrustedRuntimeResolver.validate embedding profile -> discard result
```

---

## 6. Phase 2 compatibility — store ID only, never copy secrets

```
  Phase 2 owns:                    Phase 3 stores:
  ----------------                 ----------------
  provider_configs (ciphertext)    embedding_profile_id  (FK only)
  model_profiles
  runtime_settings
  TrustedRuntimeResolver

  Phase 3 NEVER copies into domain row, manifest, compose, or .data:
  - provider credential / ciphertext
  - endpoint / base URL
  - model JSON / LLM snapshot
  - embedding API key
  - domain.env
```

**Create-time check:**

```
POST /admin/domains { embeddingProfileId }
    -> must be purpose=embedding
    -> TrustedRuntimeResolver.resolve_embedding_profile(id)
    -> resolved object DISCARDED immediately
    -> NO provider HTTP call
    -> store embedding_profile_id in domains row only
```

**Explain:** Domain locks embedding profile at create. Profile cannot PATCH/DELETE while referenced. Empty domain? hard-delete + recreate — no re-embed workflow in Phase 3.

---

## 7. Low-entropy state model — three states only

```
  PERSISTED domain.state:
  -----------------------
  stopped   | runtime not serving (container absent)
  running   | runtime serving (container up + health OK expected)
  deleting  | hard delete in progress (only safe intermediate)

  NOT persisted as domain state:
  ----------------------------
  provisioning, starting, stopping, failed, archived, available, health enum
  -> those live in domain_operations or derive from observation
```

**Work vs state:**

```
create/start/stop/delete in flight
    -> one running domain_operations row

success/failure
    -> operation status (succeeded | failed)

domain.state
    -> last confirmed stable runtime fact only
```

**State machine (stable facts):**

```
  create (domain absent)
       |
       v
   [stopped]  <---------------------------+
       |                                    |
   start (success)                     stop |
       |                                    |
       v                                    |
   [running] ------------------------------+
       |
   DELETE
       |
       v
   [deleting]
       |
   controller remove all resources
       |
       v
   [row absent]  (terminal — 404 on all routes)
```

**In-flight work overlay (not domain.state):**

```
stopped + running create op   = creating
stopped + running start op    = starting
running + running stop op     = stopping
deleting + running delete op  = deleting
```

**Explain:** No `provisioning`/`starting`/`stopping`/`failed`/`archived` columns. Work = operation row. Failure = failed operation + last stable state.

---

## 8. Availability rule — derived, never stored

```
available =
    state == "running"
    AND no running domain_operation
    AND health is healthy (derived)

health derivation:
    state != running                          -> unknown
    state == running + fresh check + no fail  -> healthy
    state == running + fresh check + fail code -> unhealthy
    state == running + stale/missing check    -> unknown
```

**Fresh check:** `last_health_checked_at` within `DOMAIN_STATUS_FRESH_SECONDS`.

**Explain:** Docker "running" alone ≠ available. Need bounded private HTTP /health success + no active operation. No background poller — status refreshes on-demand when admin/member hits status/list routes.

**Idempotent:**

```
start when running + healthy  -> success, no second container
stop when stopped             -> success, no controller call
```

**Forbidden:**

```
deleting -> start | stop | create
running  -> create
any action while operation running -> 409 domain_busy
row absent -> status/start/stop/delete -> 404
```

---

## 9. DB model — two new tables (+ Phase 1/2 unchanged)

```
  +---------------------------+
  |         domains           |
  +---------------------------+
  | id (PK)                   |  admin-supplied, immutable, ^[a-z0-9][a-z0-9-]{1,62}$
  | runtime_instance_id (UQ)  |  server UUID, NEVER in API response
  | display_name (UQ)         |  human label
  | embedding_profile_id (FK) |  -> model_profiles.id RESTRICT
  | state                     |  stopped | running | deleting
  | control_generation        |  increments before each controller action
  | last_health_checked_at    |
  | last_health_failure_code  |  safe category only
  | created/updated audit     |
  +---------------------------+
           |
           | domain_id
           v
  +---------------------------+
  |    domain_operations      |
  +---------------------------+
  | id (UUID PK)              |
  | domain_id (FK CASCADE)    |
  | runtime_instance_id       |  copied for correlation, never API output
  | control_generation        |
  | type                      |  create | start | stop | delete
  | status                    |  running | succeeded | failed
  | actor_user_id             |
  | request_id                |
  | safe_error_code           |  no raw docker/upstream text
  | started_at, completed_at  |
  +---------------------------+
  UNIQUE (domain_id) WHERE status='running'  -- one active op max

  NEVER in DB: container ID, runtime URL, file path, DB URL, provider data
  Migration: 0003_domain_lifecycle
```

**Explain:** PostgreSQL `domains` = sole registry. Reject v1 `domains.json`. `domain_operations` = append-only audit, one row per lifecycle attempt. Hard delete removes domain row + cascades operations — no archive row.

---

## 10. Runtime instance identity — why it exists

```
  public domain ID:     fatigue          (admin picks, reusable after delete)
  private instance ID:  a1b2c3d4-...     (server UUID, never in API)

  RuntimeNamingPolicy derives:
    workspace:  .data/lightrag/domains/fatigue--a1b2c3d4/
    container:  ce-lr-fatigue-a1b2c3d4
    database:   ce_lr_a1b2c3d4

  container labels:
    context-engine.domain-id=fatigue
    context-engine.runtime-instance-id=a1b2c3d4-...
```

**Why:**

```
hard delete -> same ID "fatigue" may recreate
old delayed start/delete for old instance
    -> must NOT touch new instance resources
    -> instance ID + labels fence stale actions
```

**Explain:** Public ID alone insufficient after ID reuse. Every controller action targets instance-scoped resources only.

---

## 11. Transition fencing — short DB lock, not long transaction

```
  admin action (e.g. start)
       |
       v
  +-- TRANSACTION (short) ------------------+
  | lock domain row FOR UPDATE              |
  | reject if active operation (409 busy)  |
  | increment control_generation            |
  | insert domain_operations (running)      |
  | set state if needed (e.g. stays stopped)|
  +-----------------------------------------+
       |
       v
  controller start + health probe   <-- OUTSIDE transaction
  body: domainId, runtimeInstanceId, operationId, controlGeneration
       |
       v
  +-- TRANSACTION (short) ------------------+
  | UPDATE ... WHERE id AND runtime_instance_id|
  |   AND control_generation = :gen         |
  |   (no match = stale, discard result)      |
  | set terminal state + health observation   |
  | finalize operation (succeeded/failed)     |
  +-----------------------------------------+
       |
       v
  safe DTO response
```

**Explain:** Never hold DB transaction open during Docker/HTTP work. Stale operation (age > `DOMAIN_LIFECYCLE_TIMEOUT_SECONDS`)? Reconcile on next admin status/action via controller inspect — no worker, no event bus.

**Three lean controls:**

```
1. runtime_instance_id   — new create = new resource identity
2. control_generation    — late finalizer cannot overwrite newer truth
3. one active operation  — partial unique index serializes work
```

---

## 12. Create domain flow

```
  Admin                    API                      Controller
    |                        |                            |
    | POST /admin/domains    |                            |
    | {id, displayName,      |                            |
    |  embeddingProfileId}   |                            |
    |----------------------->|                            |
    |                        | require_admin              |
    |                        | validate ID + displayName  |
    |                        | generate runtime_instance_id|
    |                        | resolver check embedding   |
    |                        | TX: state=stopped + create op|
    |                        | POST .../provision         |
    |                        |--------------------------->|
    |                        |                            | mkdir workspace/logs
    |                        |                            | CREATE DB ce_lr_<fp>
    |                        |                            | NO container start
    |                        | TX: create op succeeded    |
    | 200 domain summary     |                            |
    |<-----------------------|                            |

  Result:
    - 1 domains row (stopped)
    - 1 domain_operations row (create, succeeded)
    - .data/lightrag/domains/<id>--<fp>/workspace + logs/
    - empty PostgreSQL database ce_lr_<fp>
    - NO running container
    - NO secrets in .data
```

**Explain:** Create = ensure storage only. Start is separate step. Rejects duplicate ID, duplicate display name, synthesis profile, malformed ID, unresolvable embedding profile.

---

## 13. Start domain flow

```
  Admin                    API                      Controller              LightRAG
    |                        |                            |                    |
    | POST .../start         |                            |                    |
    |----------------------->|                            |                    |
    |                        | TX: start op running       |                    |
    |                        | POST .../start             |                    |
    |                        |--------------------------->|                    |
    |                        |                            | ensure storage     |
    |                        |                            | remove stale container
    |                        |                            | create ce-lr-<id>-<fp>
    |                        |                            | private net, no ports
    |                        |                            | mount workspace/logs
    |                        |                            | start container ---->|
    |                        |                            | wait bounded startup |
    |                        |                            | GET /health (private)|
    |                        |                            |<--- 200 healthy -----|
    |                        | TX: state=running+healthy  |                    |
    | 200 available=true     |                            |                    |
    |<-----------------------|                            |                    |

  Member GET /domains -> [{ id, displayName, available: true }]
```

**Explain:** Start succeeds only after container running AND private health OK. Health fail -> controller stop/remove container, domain stays stopped. No provider call during bootstrap.

---

## 14. Stop domain flow

```
  Admin POST .../stop
       |
       v
  TX: stop op running (state stays running until confirmed)
       |
       v
  controller stop:
    graceful stop matching container
    REMOVE container (not just stop)
       |
       v
  TX: state=stopped + health observation reset + op succeeded
       |
       v
  member list excludes domain
```

**Explain:** Stop = container removed. Workspace + DB preserved. No stopped container left to drift. Idempotent if already stopped.

---

## 15. Hard delete flow — irreversible, row gone

```
  Admin DELETE .../domains/{id}
       |
       v
  TX: state=deleting + delete op running (fence)
       |
       v
  controller remove:
    stop + remove matching container
    terminate DB connections
    DROP DATABASE ce_lr_<fp>
    recursively DELETE workspace + logs root
    verify all absent
       |
       v
  TX: DELETE domains row (cascades domain_operations)
       |
       v
  204 No Content
  GET /admin/domains/{id} -> 404
  same ID may POST create again (new runtime_instance_id)
```

**Filesystem after delete:**

```
.data/lightrag/domains/
    (matching <id>--<fp>/ folder GONE — not moved to archive)

NO .data/lightrag/deleted/ root exists
```

**Partial failure:**

```
controller fails mid-delete
    -> state stays deleting, delete op=failed
    -> admin calls DELETE again to resume
    -> no rollback, no archive, no restore
```

**Explain:** Hard delete only. No archive product. No tombstone. No `includeArchived` query param. Retry-safe — partial failure completes on retry.

---

## 16. Controller internal contract

```
  API -> controller (every request):
    Header: X-Domain-Control-Token
    Header: X-Request-ID
    Header: X-Domain-Operation-ID
    Body:   { domainId, runtimeInstanceId, operationId, controlGeneration }

  Endpoints:
    POST   /internal/v1/domains/{id}/provision
    POST   /internal/v1/domains/{id}/start
    POST   /internal/v1/domains/{id}/stop
    DELETE /internal/v1/domains/{id}
    GET    /internal/v1/domains/{id}/status

  Controller derives internally (never from browser payload):
    container name, private DNS, network, pinned image,
    workspace/log mounts, DB name, health path, timeouts

  Safe response only:
    runtimeState: absent | running
    healthState:  unknown | healthy | unhealthy
    failureCode:  container_missing | health_timeout | ... (categories)

  NEVER in response:
    container ID, docker stderr, runtime URL, path, DB URL, raw health body
```

**Explain:** Controller rejects arbitrary image/command/env/port/path. Acts only on deterministic name + labels `context-engine.domain-id` + `context-engine.runtime-instance-id`. Auth token proves API identity — not lifecycle fencing (generation + instance ID do that).

---

## 17. Availability resolver — member-facing gate

```
  GET /api/v1/domains (authenticated member)
       |
       v
  DomainAvailabilityResolver.list_available_domains()
       |
       v
  query domains where state=running AND no running operation
       |
       v
  for each candidate with stale health:
       bounded controller status refresh
       |
       v
  return only still-available (healthy + fresh)
       |
       v
  { domains: [{ id, displayName, available: true }] }

  Hidden from member response:
    embeddingProfileId, health errors, ops history, state,
    instance ID, container identity, paths, DB, provider config
```

**Explain:** Single resolver owns eligibility. Phase 6 retrieval must call `require_available_domain(id)` — don't reimplement in routes.

**Future unavailable domain:**

```
typed error: domain_unavailable
no runtime URL, no docker detail, no provider detail
```

---

## 18. Auth matrix — admin vs member

```
Route                                      | anon | member | admin
-------------------------------------------|------|--------|------
POST   /api/v1/admin/domains               | 401  |  403   | 200
GET    /api/v1/admin/domains               | 401  |  403   | 200
GET    /api/v1/admin/domains/{id}          | 401  |  403   | 200
GET    /api/v1/admin/domains/{id}/status   | 401  |  403   | 200
POST   /api/v1/admin/domains/{id}/start    | 401  |  403   | 200
POST   /api/v1/admin/domains/{id}/stop     | 401  |  403   | 200
DELETE /api/v1/admin/domains/{id}          | 401  |  403   | 204
GET    /api/v1/admin/domains/{id}/operations| 401  |  403   | 200
GET    /api/v1/domains                     | 401  |  200   | 200
```

**Explain:** Phase 1 session unchanged. Member gets one safe list route. All lifecycle control = admin only. Deleted domain = 404 everywhere.

---

## 19. Storage boundary — what lives on disk

```
  .data/lightrag/domains/<domain-id>--<instance-fingerprint>/
      workspace/     <- LightRAG runtime state (empty in P3)
      logs/          <- runtime logs (no UI in P3)

  FORBIDDEN under .data:
      domains.json manifest
      generated compose per domain
      domain.env
      provider secrets / model JSON
      deleted/ archive root
```

**Per-instance PostgreSQL DB:**

```
domain_id=fatigue, instance=a1b2c3d4  ->  database=ce_lr_a1b2c3d4
```

**Explain:** DB name derived in controller from instance fingerprint, not public ID alone. Deployment holds one runtime DB role — no per-domain passwords. Controller passes derived name to container at start only.

---

## 20. LightRAG upstream gate — prove before building

```
  BEFORE domain service code:
    pin exact LightRAG image digest
    smoke test:
      start empty container
      empty workspace + empty DB
      NO provider credential
      NO provider HTTP call
      private GET /health -> success
      stop + remove clean

  If upstream can't health-only bootstrap:
    pick compatible pin first
    DO NOT add fake API keys or model calls as workaround
```

**Explain:** Pre-build compatibility gate. Thin pinned Dockerfile OK. Fork/patch LightRAG for lifecycle = rejected.

---

## 21. Build order — don't skip steps

```
Step 0  Pin + smoke-test empty LightRAG runtime
Step 1  Domain ID validator, RuntimeNamingPolicy, instance UUID,
        three-state model, domain_operations, 0003 migration,
        embedding-profile reference guard
Step 2  Private controller skeleton + token auth + fake adapters for tests
Step 3  Create domain + admin read routes + provision flow
Step 4  Start + health/status + member availability list
Step 5  Stop + hard delete + stale-operation reconcile
Step 6  OpenAPI snapshot, integration tests, compose smoke test
```

**Explain:** Step 0 blocks everything if empty runtime can't boot. Don't write lifecycle service before controller contract exists.

---

## 22. v1 legacy vs Phase 3 — what changed

```
  v1 pattern                          Phase 3 decision
  ----------------                    ----------------
  domains.json manifest               REJECT -> PostgreSQL domains
  generated compose per domain        REJECT -> controller Docker API
  host port per runtime               REJECT -> private network only
  domain.env with secrets             REJECT -> no runtime config file
  repair/recreate/purge buttons       REJECT -> start/stop/delete only
  archive delete + tombstone          REJECT -> hard delete, row gone
  controller-only docker socket       ADOPT -> keep narrow controller
  per-domain workspace                ADOPT -> instance-scoped .data path
  per-domain LightRAG DB              ADOPT -> ce_lr_<fingerprint>
  health after startup                ADOPT -> container + HTTP health
  ID-only resource naming             REJECT -> instance-scoped naming
```

---

## 23. Common junior mistakes

```
MISTAKE                              FIX
--------------------------------     --------------------------------
domains.json as registry             PostgreSQL domains only
generate compose per domain          controller creates container
publish runtime host port            private Docker network
API mounts docker.sock               controller only
controller reads user/session DB     API authorizes, controller executes
API sends docker config object       send instance ID + generation only
store runtime URL/path in DB         derive inside controller
copy API keys to domain.env          no runtime config file in P3
provider call on create/start/health health-only bootstrap
container running = available        require health + no active op
add worker/poller now                on-demand status refresh
repair/recreate button               start ensures storage internally
archive delete / tombstone           hard delete removes row + resources
reuse archived domain ID             ID reusable only AFTER hard delete
PATCH domain / change embedding      delete empty domain + recreate
return raw Docker/LightRAG error     typed safe error category only
persist provisioning/starting state  use domain_operations for work
persist available/health enum        derive from state + observation
operation_records table name         domain_operations
DOMAIN_CONTROL_TOKEN env name        DOMAIN_CONTROLLER_AUTH_TOKEN
stop leaves container running        stop removes container
```

---

## 24. Future phases — how they hook in

```
  Phase 4  documents + parser -> still uses Phase 3 domain as runtime boundary
  Phase 5  indexing + query    -> private model handoff, embedding lock
  Phase 6  retrieval           -> DomainAvailabilityResolver.require_available_domain()
  Phase 8  ops/logs/backup       -> log viewer; no archive/restore from P3
```

**Explain:** Phase 3 domain status ≠ document index status. Don't duplicate status systems.

---

## Junior cheat sheet

```
One domain     = one isolated empty LightRAG runtime + one DB + one workspace
Registry       = PostgreSQL domains table (not JSON, not compose files)
States         = stopped | running | deleting (only three)
Work in flight = domain_operations row (not domain.state)
Available      = running + no active op + fresh healthy
Hard delete    = 204, row gone, resources gone, ID reusable
API            = no docker.sock, no .data, no secrets in responses
Controller     = docker.sock + .data + fixed 5 actions + internal token
Instance ID    = private UUID scopes all runtime resources
Member sees    = GET /api/v1/domains (available only)
Admin manages  = /api/v1/admin/domains/*
Phase 3 skips  = docs, ingest, chat, provider calls, UI, poller, archive
```

---

## Mental model (one line)

**Admin registers empty domain in DB → controller provisions private storage → start spins pinned LightRAG container → health OK → member sees name in list → stop removes container → hard delete wipes everything including DB row — all without browser ever touching Docker, paths, or provider keys.**

---

## Related docs

- [`ce-p3-knowledge-domains-runtime-lifecycle.md`](../ce-p3-knowledge-domains-runtime-lifecycle.md) — full spec
- [`ce-p2-admin-configs-runtime-settings.md`](../ce-p2-admin-configs-runtime-settings.md) — embedding profile source
- [`p22-architecture-diagrams.md`](../p2/p22-architecture-diagrams.md) — Phase 2 diagrams (prerequisite)
- [`p21-core-rules.md`](../p2/p21-core-rules.md) — shared rules cheat sheet
