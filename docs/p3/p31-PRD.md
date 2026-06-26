# Context Engine — Phase 3 PRD

## Knowledge Domains + Private Runtime Lifecycle

**Status:** Draft greenfield product req
**Delivery:** API-first. No browser UI.
**Depends on:** Phase 1 — Trusted Application Foundation; Phase 2 — Trusted Provider, Model, Parser Configuration
**Primary users:** Administrators
**Member users:** Read-only safe available-domain list
**Target deploy:** One trusted internal deploy; ~5–10 concurrent users
**Deletion policy:** Hard delete only. No archive, restore, tombstone.

---

## 1. Problem

Context Engine need safe, low-entropy way create + operate isolated Knowledge Domains before document ingestion, retrieval, chat exist.

Legacy impl mixes domain metadata, generated Compose files, runtime env files, Docker lifecycle logic, container addresses, runtime logs, user-facing controls. Creates duplicate ownership, leaks deploy detail into browser behavior, makes lifecycle recovery + deletion hard reason about.

Phase 3 creates one authoritative domain registry + one narrow private runtime-control boundary.

```text
Administrator
→ Context Engine API
→ authoritative domain registry + lifecycle history
→ private domain lifecycle controller
→ one isolated empty LightRAG runtime per started domain
```

Domain = empty, future-ready isolation unit. Phase proves: create, start, stop, observe safely, hide when unavailable, permanently remove — no domain-owned resources left behind.

---

## 2. Product Outcome

Admin can: create Knowledge Domain with one approved embedding profile, provision empty private runtime storage, start/stop private LightRAG runtime, inspect safe lifecycle/status info, permanently delete domain.

Member sees only domains currently available for future use.

Successful hard delete → no domain-owned runtime resource. Same public domain ID can recreate later as wholly new isolated instance.

```text
Admin creates domain
→ empty private workspace/log root + runtime DB provisioned
→ domain remains stopped
→ admin starts domain
→ private health check succeeds
→ members see domain as available
→ admin stops domain
→ members no longer see it
→ admin hard-deletes domain
→ runtime, DB, workspace, logs, registry row, operation records gone
```

---

## 3. Goals

Phase 3 must deliver:

1. One authoritative Knowledge Domain registry in app DB.
2. Admin-only create, start, stop, inspect, hard-delete lifecycle ops.
3. One private empty LightRAG runtime per started domain.
4. One private workspace/log root + one private LightRAG DB per domain instance.
5. One immutable embedding-profile ref per domain, selected at creation.
6. One narrow Docker-privileged domain lifecycle controller, inaccessible to browsers.
7. Bounded private runtime health checks.
8. Member-safe derived domain availability.
9. Low-entropy lifecycle model: stable state, separate ops, derived health, derived availability.
10. Safe partial-failure + stale-op handling.
11. True hard delete with verified absence of all domain-owned resources.
12. No provider execution or provider network calls.
13. Unit, integration, API contract, actual Compose smoke tests.

---

## 4. Non-Goals

Phase 3 must not build:

* Browser domain-management UI;
* document upload, source files, document metadata, parsing, parser execution;
* source artifacts, chunks, images, tables, vectors, graph data, evidence, retrieval, chat, SSE;
* queues, workers, scheduled jobs, event buses, status pollers, autonomous repair loops;
* LightRAG document APIs, ingest APIs, retrieval APIs, Web UI exposure;
* provider connectivity tests, provider SDKs, provider calls, provider credential mounts, generated runtime secrets;
* runtime-log UI, raw runtime logs, container inspection output, browser-visible runtime topology;
* archive, restore, soft delete, purge, repair, recreate, regenerate, rebuild, migration actions;
* arbitrary image, command, mount, network, env, DB, runtime config;
* generated Compose files, domain manifests, per-domain env files;
* Kubernetes, multi-host orchestration, service mesh, workflow engines, generic ops frameworks;
* legacy migration.

Phase 3 domain = empty. Establishes safe lifecycle boundary for later phases.

---

## 5. Users + Permissions

| Actor             | Allowed                                                                      | Not allowed                                                                     |
| ----------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Anonymous         | None                                                                         | All domain routes                                                               |
| Member            | List safe available domains                                                  | Domain internals, lifecycle actions, op history, runtime status detail            |
| Administrator     | Create, list, inspect, start, stop, hard-delete domains; read safe op history | Direct browser access to controller, Docker, LightRAG, DB, files, logs          |
| Application API   | Own registry, op records, authz, availability, lifecycle orchestration       | Docker socket, host `.data`, provider decryption for runtime config              |
| Domain controller | Provision, start, stop, remove, inspect fixed runtime resources              | App DB mutation, browser auth, provider/model config, provider decryption       |

Rules:

```text
Anonymous admin request → 401 unauthenticated
Member admin request → 403 forbidden
Admin domain request → allowed after server-side require_admin
Member GET /api/v1/domains → safe available domains only
```

Phase 1 opaque HttpOnly DB-backed session handling + server-side role enforcement unchanged.

---

## 6. Product Principles + Non-Negotiable Rules

### 6.1 One domain = one future isolation boundary

Knowledge Domain = future unit of:

* runtime isolation;
* document ownership;
* retrieval isolation;
* evidence scope;
* lifecycle management.

Phase 3 creates no documents, sources, retrieval data inside boundary.

### 6.2 Phase 2 remains sole owner of trusted config

Phase 3 stores only:

```text
embedding_profile_id
```

Must not store, write, return, mount, log, generate:

```text
provider credential
credential ciphertext
provider endpoint/base URL
model-profile JSON
LLM profile snapshot
embedding API key
runtime secret name
generated domain.env
generated Compose file
browser-visible runtime configuration
```

At creation: selected embedding profile must exist, be `purpose=embedding`, resolve privately through:

```text
TrustedRuntimeResolver.resolve_embedding_profile(profile_id)
```

Resolved private config discarded immediately. Phase 3 makes no provider request.

Embedding profile referenced by current domain cannot change/delete under Phase 2 profile rules. After hard delete, ref disappears → normal Phase 2 behavior resumes.

### 6.3 Private control plane

Browser communicates only with Context Engine API.

Browser must never access:

```text
Domain Lifecycle Controller
Docker Engine
LightRAG runtime
runtime health endpoint
runtime database
workspace/log path
runtime logs
container identifiers
private hostnames or URLs
```

API must never mount Docker socket. Only private lifecycle controller has Docker Engine access.

### 6.4 Fixed controller actions only

Controller supports only:

```text
provision
start
stop
remove
inspect
```

Derives all resource names, paths, DB names, networks, image, fixed ports, health endpoint, timeouts internally.

No caller can submit arbitrary:

```text
image
command
mount
network
port
environment
database name
runtime URL
shell command
provider credential
```

### 6.5 Empty runtime only

Every Phase 3 runtime must start + return successful private health response with:

```text
empty workspace
empty runtime database
no uploaded document
no provider credential
no provider endpoint request
```

Chosen LightRAG revision/image pinned exactly. Proven in real Docker smoke test before lifecycle work accepted.

---

## 7. Domain Model

### 7.1 Public identity + private runtime identity

Each domain has two identities.

| Identity              | Visibility             | Purpose                                                                    |
| --------------------- | ---------------------- | -------------------------------------------------------------------------- |
| `id`                  | Public safe identifier | API route identity, user-visible selection, immutable while row exists     |
| `runtime_instance_id` | Private UUID           | Runtime resources, stale-action fencing, safe public-ID reuse after delete |

Domain ID rule:

```text
^[a-z0-9][a-z0-9-]{1,62}$
```

Domain ID: admin-supplied, path-safe, immutable while domain exists, not derived from `display_name`.

`display_name` = human metadata only. Never determines resource names, paths, DB names, authz.

Hard-deleted public ID reusable only after successful deletion. Re-creation always gets new private `runtime_instance_id`.

### 7.2 Domain record

```text
id
runtime_instance_id
display_name
embedding_profile_id
state
control_generation
last_health_checked_at
last_health_failure_code
created_at
created_by_user_id
updated_at
updated_by_user_id
```

Constraints:

* `id` primary key.
* `runtime_instance_id` unique, never returned by API.
* `display_name` unique while domain exists.
* `embedding_profile_id` required, references embedding model profile.
* `control_generation` non-negative, increments before every controller action.
* health failure = safe category only, never raw Docker, DB, LightRAG, provider, path, stack-trace text.

### 7.3 Domain operation record

Lifecycle work ≠ domain state. Each lifecycle attempt = domain-specific op record:

```text
id
domain_id
runtime_instance_id
control_generation
type: create | start | stop | delete
status: running | succeeded | failed
actor_user_id
request_id
safe_error_code
started_at
completed_at
```

Rules:

* One op row per lifecycle attempt.
* Only one `running` op per domain.
* No generic ops/jobs platform in Phase 3.
* No raw command output, payload JSON, runtime path, DB name, provider data, credential, raw exception stored.
* Successful hard delete cascades op history deletion.

---

## 8. Low-Entropy Lifecycle Contract

### 8.1 Persisted domain states

```ts
type DomainState =
  | "stopped"
  | "running"
  | "deleting";
```

Do not persist:

```text
provisioning
starting
stopping
failed
archived
available
health enum
```

### 8.2 Ops separate from stable facts

| Previous-style state | Phase 3 representation                 | Reason                              |
| -------------------- | -------------------------------------- | ----------------------------------- |
| provisioning         | `stopped` + running `create` operation | Provisioning = work, not identity   |
| starting             | `stopped` + running `start` operation  | Runtime not confirmed yet           |
| stopping             | `running` + running `stop` operation   | Runtime remains until stop confirms |
| failed               | Stable state + failed operation        | Failure = op result                 |
| archived             | Domain row absent after hard delete    | Archive not Phase 3 product         |

### 8.3 Health = observation, not state

Persist only:

```text
last_health_checked_at
last_health_failure_code
```

Derive health:

```text
state != running → unknown
running + fresh successful check → healthy
running + fresh safe failure → unhealthy
running + stale/missing check → unknown
```

### 8.4 Availability derived, never stored

`DomainAvailabilityResolver` = sole server-side availability owner:

```text
available =
  state == running
  AND no running domain operation
  AND health is healthy
```

No API, browser, DB column, runtime process persists `available`.

### 8.5 Valid lifecycle transitions

```text
Create
absent
→ stopped + running create operation
→ stopped + succeeded create operation

Start
stopped
→ stopped + running start operation
→ running + succeeded start operation, only after healthy private probe

Stop
running
→ running + running stop operation
→ stopped + succeeded stop operation

Delete
stopped or running
→ deleting + running delete operation
→ row absence after verified removal
```

Create failure → domain `stopped` + failed create op. Later start re-runs required empty storage provisioning internally.

### 8.6 Forbidden transitions

```text
deleting → start
deleting → stop
deleting → create
running → create
any lifecycle action while domain operation is running
row absent → status/start/stop/delete
```

### 8.7 Idempotent behavior

```text
start while running and healthy
→ return current safe summary; no new container

stop while stopped
→ return current safe summary; no controller call

delete while deleting with running operation
→ conflict domain_busy

delete while deleting after failed/no active operation
→ resume hard delete

read/status/start/stop/delete after hard delete
→ 404 not_found
```

---

## 9. Runtime Topology + Storage Boundary

### 9.1 Logical topology

```text
Admin API client / curl / automated tests
        ↓
Context Engine API
  ├─ require_admin
  ├─ DomainLifecycleService
  ├─ DomainAvailabilityResolver
  ├─ application PostgreSQL
  │   ├─ domains
  │   └─ domain_operations
  └─ private DomainControllerClient
        ↓ private control network
Domain Lifecycle Controller
  ├─ narrow Docker Engine access
  ├─ private per-domain workspace/log root
  ├─ private per-domain LightRAG database
  ├─ fixed provision/start/stop/remove/inspect actions
  └─ bounded private HTTP health probe
        ↓ private runtime network
One pinned private LightRAG runtime per started domain
```

### 9.2 Runtime components

| Component           | Responsibility                             | Browser/public access | Docker socket |     Host data root | Provider credentials |
| ------------------- | ------------------------------------------ | --------------------: | ------------: | -----------------: | -------------------: |
| `postgres`          | App DB + private runtime DBs               |                    No |            No |                 No |                   No |
| `migrate`           | Alembic migration execution                |                    No |            No |                 No |                   No |
| `api`               | App API, registry, authz, availability     |  Application API only |            No |                 No |                   No |
| `domain-controller` | Lifecycle actions + private health probe   |                    No |           Yes |                Yes |                   No |
| `ce-lr-*`           | One empty runtime per started domain       |                    No |            No | Matching root only |                   No |

### 9.3 Network rules

```text
Browser
→ application network
→ Context Engine API
→ private control network
→ Domain Lifecycle Controller
→ private runtime network
→ domain LightRAG runtime
→ private storage network
→ PostgreSQL
```

Required restrictions:

* Controller has no published host port.
* Runtime has no published host port.
* API has no Docker socket mount.
* API has no host `.data` mount.
* Controller = private service DNS only.
* Runtime = private runtime network only.
* Runtime mounts only matching workspace/log root.
* No CORS/proxy route exposes controller or runtime endpoints.

### 9.4 Host-visible storage

Controller alone owns host-visible runtime root:

```text
.data/
└── lightrag/
    └── domains/
        └── <domain-id>--<instance-fingerprint>/
            ├── workspace/
            └── logs/
```

Root must not contain:

```text
archive/
deleted/
source/
derived/
domain.env
generated Compose files
domain manifest JSON
provider secret cache
```

No document source root until later document phase.

### 9.5 Runtime names

All runtime resources derive only from validated domain ID + private runtime instance ID.

```text
workspace/log root: .data/lightrag/domains/fatigue--a1b2c3d4/
container:          ce-lr-fatigue-a1b2c3d4
runtime database:   ce_lr_a1b2c3d4
```

Exact formatting = implementation-owned. Must respect Docker/PostgreSQL limits, remain deterministic for one domain instance.

### 9.6 Runtime DB rule

One internal PostgreSQL server → one private LightRAG DB per runtime instance.

Controller derives + creates/drops DB names internally. Callers never provide DB name or URL. DB URLs never stored in domains, returned by API, exposed to users.

---

## 10. Private Domain Lifecycle Controller

### 10.1 Purpose

Docker Engine access = host privilege. Browser-facing app API must never receive it.

Controller = narrow privilege boundary, not general orchestration platform.

### 10.2 Internal service auth

API + controller share one deploy-held token:

```text
DOMAIN_CONTROLLER_AUTH_TOKEN
```

Required headers:

```text
X-Domain-Control-Token
X-Request-ID
X-Domain-Operation-ID
```

Rules:

* Token exists only in API/controller envs.
* Token never browser-visible, logged, stored in app tables, returned by API.
* Token comparison constant-time.
* Controller has no published port.
* Controller accepts no browser session/cookie.
* Token proves API-to-controller identity only; not stale-action fencing.

Deploy docs must define: generation, injection, rotation, non-logging, startup failure when missing.

### 10.3 Controller action envelope

```json
{
  "domainId": "fatigue",
  "runtimeInstanceId": "private UUID",
  "operationId": "private UUID",
  "controlGeneration": 7
}
```

Controller derives all runtime-resource details internally.

### 10.4 Safe controller response

```ts
type RuntimeStatus = {
  runtimeState: "absent" | "running";
  healthState: "unknown" | "healthy" | "unhealthy";
  observedAt: string;
  failureCode:
    | "container_missing"
    | "startup_timeout"
    | "connection_refused"
    | "health_timeout"
    | "health_http_error"
    | "health_invalid_response"
    | "runtime_operation_failed"
    | "storage_remove_failed"
    | null;
};
```

Responses must not include:

```text
container ID
container inspect JSON
stdout/stderr
Docker error text
runtime URL
private DNS
filesystem path
database name or URL
provider data
credential
raw health response
```

### 10.5 Controller actions

**Provision**

```text
Validate domain + instance identities
→ derive workspace/log root + runtime DB
→ ensure root + DB exist
→ do not start runtime
→ return absent/unknown
```

**Start**

```text
Validate identities
→ ensure storage exists
→ remove stale matching container if present
→ create matching private container from pinned image
→ attach private runtime network
→ mount matching workspace/log root only
→ publish no host port
→ start
→ run bounded private health probe
→ healthy: return running/healthy
→ unhealthy: stop/remove container; return absent/unhealthy
```

**Stop**

```text
Validate identities
→ stop matching container within bounded grace period
→ remove matching container
→ preserve workspace/log root + runtime DB
→ return absent/unknown
```

**Remove**

```text
Validate identities
→ stop/remove matching container if present
→ terminate active connections to matching runtime DB
→ drop matching runtime DB if present
→ recursively remove matching workspace/log root if present
→ verify absence
→ return safe removed status
```

**Inspect**

```text
Validate identities
→ inspect only matching managed labels
→ absent: return absent/unknown
→ running: bounded private health probe
→ return running/healthy or running/unhealthy
```

### 10.6 Controller bounds

```text
DOMAIN_LIFECYCLE_TIMEOUT_SECONDS = 90
```

App client timeout exceeds this by small fixed margin.

Controller must not continue lifecycle work after deadline. Phase 3 has no background continuation or automatic retry.

---

## 11. Health, Status, Availability

### 11.1 Sources of truth

| Signal               | Owner                      | Product use                  |
| -------------------- | -------------------------- | ---------------------------- |
| Domain state         | Application DB             | Stable lifecycle fact        |
| Active operation     | Application DB             | Conflicting-action exclusion |
| Runtime presence     | Controller                 | Process observation          |
| Private health probe | Controller                 | Runtime health observation   |
| Availability         | DomainAvailabilityResolver | Member eligibility           |

### 11.2 On-demand status only

Phase 3 has no poller or status worker.

```text
Admin GET status
→ bounded controller inspect
→ update health observation only when state=running

Member GET /api/v1/domains
→ evaluate running/no-operation candidates
→ refresh stale health candidates with bounded controller inspect
→ return only available domains
```

Sufficient for few active domains + 5–10 concurrent users.

### 11.3 Reconciliation observations

```text
DB running + controller absent
→ state=stopped
→ safe container_missing observation

DB running + controller healthy
→ remain running
→ fresh successful health check

DB running + controller unhealthy
→ remain running
→ fresh safe failure code

DB stopped + controller running
→ never expose to members
→ safe runtime_drift observation
→ next start removes/replaces stale runtime
```

No status route auto-stops, starts, repairs, restarts runtime.

### 11.4 Member-safe behavior

Unavailable domains omitted from member list.

Future dependent API with known unavailable domain → typed `domain_unavailable` without topology, health detail, deploy info.

---

## 12. Stale-Action Fencing + Recovery

Hard deletion + public-ID reuse → material stale-action risk:

```text
Delayed old start/delete for domain "fatigue"
must never change newly re-created "fatigue" domain.
```

Phase 3 uses three controls:

1. **Private runtime instance ID** — every creation gets new identity.
2. **Control generation** — increments before every controller action, guards DB finalization.
3. **One active op per domain** — partial unique constraint blocks concurrent lifecycle ops.

Runtime resources must carry both labels:

```text
context-engine.domain-id=<domain-id>
context-engine.runtime-instance-id=<runtime-instance-id>
```

Controller action may only target resources matching both labels.

Finalization updates must require:

```text
id = domain_id
AND runtime_instance_id = expected_instance_id
AND control_generation = expected_generation
```

Stale result with no matching current row → discarded safely. Cannot mutate re-created domain.

### 12.1 Reconcile on access only

Before admin status/start/stop/delete:

```text
No active operation → continue.

Active operation within timeout → domain_busy.

Active operation beyond timeout → controller inspect matching private instance.
```

Settlement:

```text
Expected postcondition confirmed → operation succeeded.
Action did not complete → operation failed; preserve observed stable state.
Controller unavailable/ambiguous → keep operation running; return runtime_unavailable.
```

Examples:

```text
Stale start + healthy runtime → running + successful start.
Stale stop + absent container → stopped + successful stop.
Stale delete + all resources absent → delete domain row; cascade operations.
Stale start + no container after deadline → stopped + failed start.
Ambiguous state → remain busy; do not guess.
```

Bounded reconciliation, not autonomous repair loop.

---

## 13. Hard-Delete Contract

### 13.1 Public operation

```text
DELETE /api/v1/admin/domains/{domain_id}
```

Success:

```text
204 No Content
```

`204` means:

```text
matching runtime container absent
matching runtime database absent
matching workspace/log root absent
domain row absent
domain operation rows absent
```

### 13.2 Delete behavior

```text
Lock domain row
→ reject conflicting operation
→ state=deleting
→ increment control generation
→ delete operation=running
→ commit

Call controller remove

Lock current domain using ID + instance ID + generation
→ controller verified removal
→ delete domain row
→ cascade operation rows
→ return 204
```

### 13.3 Partial failure

```text
Domain remains deleting.
Delete operation becomes failed with safe error code.
Domain unavailable.
Start, stop, create blocked.
Admin may call DELETE again to resume removal.
```

No rollback, archive, restore, resource recreation, compensation workflow.

### 13.4 Data retention boundary

Successful delete removes all domain-owned resources.

App-wide request telemetry may retain generic request IDs under Phase 1 policy. Must not retain runtime paths, DB names, container IDs, raw engine output, provider data, credentials, secret-bearing config.

---

## 14. Public Application API

### 14.1 Route groups

```text
/api/v1/admin/domains
/api/v1/domains
```

No browser route to controller or LightRAG.

### 14.2 Administrator routes

All require server-side `require_admin`.

| Method | Route                                          | Purpose                           |
| ------ | ---------------------------------------------- | --------------------------------- |
| POST   | `/api/v1/admin/domains`                        | Create + provision empty domain   |
| GET    | `/api/v1/admin/domains`                        | List safe current domains         |
| GET    | `/api/v1/admin/domains/{domain_id}`            | Read safe summary                 |
| GET    | `/api/v1/admin/domains/{domain_id}/status`     | Refresh/read safe runtime status  |
| POST   | `/api/v1/admin/domains/{domain_id}/start`      | Ensure/start runtime              |
| POST   | `/api/v1/admin/domains/{domain_id}/stop`       | Stop/remove runtime container     |
| DELETE | `/api/v1/admin/domains/{domain_id}`            | Irreversible hard delete          |
| GET    | `/api/v1/admin/domains/{domain_id}/operations` | Safe lifecycle history            |

No endpoints for:

```text
PATCH domain
replace embedding profile
archived/deleted domain view
restore/archive/permanent-delete variant
repair/recreate/regenerate/rebuild
runtime URL/host port
runtime logs
Docker command
LightRAG passthrough
uploads/documents
```

### 14.3 Member route

```text
GET /api/v1/domains
```

Requires authenticated user. Returns available domains only:

```json
{
  "domains": [
    {
      "id": "fatigue",
      "displayName": "Fatigue Analysis",
      "available": true
    }
  ]
}
```

Member output must never include:

```text
embedding profile
health failure
operation history
state
runtime instance ID
container identity
host/port
path/database
provider/model/parser configuration
```

### 14.4 Create request

```json
{
  "id": "fatigue",
  "displayName": "Fatigue Analysis",
  "embeddingProfileId": "uuid"
}
```

Validation:

```text
id: ^[a-z0-9][a-z0-9-]{1,62}$
displayName: required after trim; maximum 120 characters
embeddingProfileId: UUID; existing embedding profile; privately resolvable
```

Reject fields:

```text
runtimeInstanceId
controlGeneration
hostPort
baseUrl
workspace
database
provider
modelId
apiKey
parser
retrievalMode
topK
```

### 14.5 Safe admin summary

```json
{
  "id": "fatigue",
  "displayName": "Fatigue Analysis",
  "embeddingProfileId": "uuid",
  "state": "running",
  "health": {
    "state": "healthy",
    "checkedAt": "2026-06-26T12:00:03Z",
    "failureCode": null
  },
  "available": true,
  "activeOperation": null,
  "createdAt": "2026-06-26T12:00:00Z",
  "createdByUserId": "uuid",
  "updatedAt": "2026-06-26T12:00:03Z"
}
```

`runtimeInstanceId` + `controlGeneration` never appear.

Create/start/stop return op ID + safe summary. Hard delete returns `204` only after verified removal.

### 14.6 Error contract

| HTTP | Code                        | Meaning                                                     |
| ---: | --------------------------- | ----------------------------------------------------------- |
|  401 | `unauthenticated`           | Missing or invalid session                                  |
|  403 | `forbidden`                 | Member attempted admin route                                |
|  404 | `not_found`                 | No current domain row                                       |
|  409 | `conflict`                  | Duplicate ID/display name, busy domain, incompatible action |
|  422 | `validation_failed`         | Malformed request or invalid ID                             |
|  422 | `configuration_unavailable` | Selected embedding profile cannot resolve                   |
|  422 | `configuration_invalid`     | Wrong profile purpose/incompatible config                   |
|  503 | `runtime_unavailable`       | Controller unavailable or action safely failed              |
|  500 | `internal_error`            | Unexpected safe failure                                     |

No response exposes raw Docker, LightRAG, DB, provider, filesystem, network, secret material.

---

## 15. Service Ownership

| Concern                                                    | Canonical owner              | Not owner                                               |
| ---------------------------------------------------------- | ---------------------------- | ------------------------------------------------------- |
| Lifecycle orchestration, DB state, op rows, fencing        | `DomainLifecycleService`     | Docker, direct filesystem mutation, provider decryption |
| Member availability                                        | `DomainAvailabilityResolver` | Lifecycle mutation                                      |
| Domain persistence                                         | `DomainRepository`           | Controller, paths, auth                                 |
| Lifecycle history                                          | `DomainOperationRepository`  | Generic jobs platform                                   |
| Controller calls/safe DTO mapping                          | `DomainControllerClient`     | User auth, DB state                                     |
| Embedding-profile validation                               | `TrustedRuntimeResolver`     | Domain/runtime mutation                                 |
| Names, Docker actions, storage, health                     | `DomainRuntimeController`    | App DB, users, provider config                          |
| Runtime resource derivation                                | `RuntimeNamingPolicy`        | Browser input parsing                                   |
| Schema changes                                             | Alembic migration            | Runtime provisioning                                    |

Required direction:

```text
API route
→ require_admin
→ DomainLifecycleService
→ DB lock/fence/operation transaction
→ DomainControllerClient
→ private controller
→ guarded DB finalization
→ safe DTO or 204
```

Forbidden direction:

```text
route → Docker socket
route → filesystem
route → generated Compose/domain.env
route → provider decryption
route → raw health response
controller → application DB
controller → browser auth
member route → direct controller/runtime URL
```

---

## 16. Configuration + Deploy Requirements

### 16.1 Required env

```dotenv
# Controller-only host data root.
CONTEXT_DATA_ROOT=./.data

# API and controller only.
DOMAIN_CONTROLLER_AUTH_TOKEN=replace-with-long-random-value
DOMAIN_CONTROL_URL=http://domain-controller:8020

# Bounded lifecycle/status actions.
DOMAIN_LIFECYCLE_TIMEOUT_SECONDS=90
DOMAIN_RUNTIME_HEALTH_TIMEOUT_SECONDS=5
DOMAIN_STATUS_FRESH_SECONDS=15

# Exact approved runtime image; never latest.
LIGHTRAG_RUNTIME_IMAGE=context-engine-lightrag:approved-pin
LIGHTRAG_RUNTIME_CONTAINER_PORT=9621
LIGHTRAG_RUNTIME_HEALTH_PATH=/health

# Controller only; never stored per domain.
LIGHTRAG_RUNTIME_DATABASE_URL=postgresql://lightrag_runtime:change-me@postgres:5432/postgres
```

Do not introduce:

```dotenv
LIGHTRAG_DOMAIN_PORT=
LIGHTRAG_DOMAIN_BASE_URL=
LIGHTRAG_DOMAIN_WORKSPACE=
LIGHTRAG_DOMAIN_ENV=
LIGHTRAG_PROVIDER_SECRET=
LIGHTRAG_MODEL_PROFILE_JSON=
NEXT_PUBLIC_DOMAIN_CONTROL_URL=
NEXT_PUBLIC_LIGHTRAG_*
```

### 16.2 Static Compose services

```text
postgres
migrate
api
domain-controller
```

Domain runtimes = dynamic. Not in root Compose.

### 16.3 Deploy checks

```text
API has no Docker socket.
Controller has no host-published port.
Runtime has no host-published port.
Only controller mounts host .data.
No archive/deleted root exists.
No generated Compose/domain.env exists.
Runtime image pinned exactly.
Controller fails startup when token/config missing.
```

---

## 17. Operational Failure Rules

| Situation                                | Required behavior                                                                        |
| ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| Create provisioning fails                | Domain remains `stopped`; create op failed; later start may ensure storage               |
| Start health check fails                 | New container stopped/removed; domain remains `stopped`; safe failure                    |
| Stop fails                               | Domain remains `running` until absence confirmed; safe failure or bounded reconciliation |
| Controller unavailable                   | Return `runtime_unavailable`; do not guess state or release conflicting op                 |
| Runtime disappears while DB says running | Safe `container_missing`; state → `stopped`; members cannot see domain                   |
| Runtime unhealthy                        | State remains `running`; health unhealthy; members cannot see domain                     |
| Lifecycle call exceeds bound             | No automatic continuation; reconcile only on later admin access                          |
| Hard delete partially fails              | State remains `deleting`; retry only through new admin DELETE                            |
| Delayed old completion                   | Fencing discards stale result; cannot affect replacement domain                          |
| Referenced embedding-profile edit/delete | Phase 2 returns conflict while ref exists                                                |

Phase 3: no automatic retry, auto-repair, background continuation, event-driven reconciliation, worker.

---

## 18. Acceptance Criteria

Phase 3 accepted only when all pass.

### 18.1 Core lifecycle

```text
1. Phase 1 auth/session gate passes.
2. Phase 2 trusted-config gate passes.
3. Admin creates domain with valid embedding profile.
4. Create provisions empty matching workspace/log root + runtime DB.
5. Create completes state=stopped with no runtime container.
6. Create makes no provider network request.
7. Admin starts stopped domain.
8. Start sets running only after successful private health probe.
9. Started runtime has no published host port.
10. Member sees only healthy, running domains with no active operation.
11. Unhealthy, stale, stopped, deleting, in-progress domains unavailable.
12. Admin stops running domain.
13. Stop removes container while preserving workspace/log root + runtime DB.
14. Admin can inspect safe status + op history.
15. Status exposes no private resource identity, path, DB, host, provider, secret.
```

### 18.2 Auth + private boundaries

```text
16. Anonymous admin routes return 401.
17. Member admin routes return 403.
18. Member domain list returns only public safe fields.
19. Browser never receives controller URL, runtime URL, Docker detail, runtime secret.
20. API has no Docker socket mount.
21. Controller has no host-published port.
22. Dynamic runtime has no host-published port.
23. Controller accepts authenticated private fixed actions only.
24. Caller cannot control image, command, mount, env, network, port, DB, path.
```

### 18.3 Integrity, fencing, deletion

```text
25. One active lifecycle op max per domain.
26. Active op blocks conflicts.
27. Stale lifecycle result cannot overwrite newer state.
28. Old action cannot touch re-created domain with same public ID.
29. Referenced embedding profiles cannot update/delete while domain exists.
30. Delete from running/stopped enters deleting before resource removal.
31. DELETE returns 204 only when container, runtime DB, workspace/log root, domain row, op rows absent.
32. Partial delete remains deleting; resumes through DELETE retry.
33. No archive, deleted root, tombstone, restore record, recreation path.
34. Recreated public ID receives new private runtime instance.
```

### 18.4 Test + docs gate

```text
35. Unit tests cover transitions, validation, availability, fencing, safe errors, profile guards.
36. Integration tests cover roles, create/start/stop/status/delete/recreate, partial-delete retry.
37. Compose smoke test proves provider-free empty runtime start/health/stop/delete.
38. OpenAPI exposes no private runtime/resource/secret/controller field.
39. Controller token generation/rotation/non-logging contract documented.
40. API contract + lifecycle README documented.
```

---

## 19. Test Scenarios

### Unit tests

| Scenario             | Must prove                                                         |
| -------------------- | ------------------------------------------------------------------ |
| Domain ID validation | Safe lower-case IDs only                                           |
| Runtime identity     | Private UUID unique, never public                                  |
| Runtime naming       | Same ID+instance deterministic; different instances cannot collide |
| Create               | Stopped domain + op; provisioning success/failure                  |
| Start                | Running only after health success                                  |
| Failed start         | Container cleanup; stopped state; safe error                       |
| Stop                 | Container removed; state stopped                                   |
| Delete               | Fences first; verified removal deletes row                         |
| Delete retry         | Failed deleting op resumes safely                                  |
| Recreate             | Same public ID gets new instance/resources                         |
| Old action isolation | Old instance cannot target new resources                           |
| Active operation     | DB constraint blocks conflict                                      |
| Late finalizer       | Generation mismatch cannot overwrite newer state                   |
| Stale reconciliation | Confirmed state settles; ambiguity remains busy                    |
| Availability         | Only running/no-op/fresh-healthy available                         |
| Embedding guard      | Referenced profile cannot change/delete                            |
| Error mapping        | No raw controller/provider detail                                  |
| Controller token     | Missing/wrong token rejected                                       |
| Provider isolation   | No provider client used                                            |

### Integration tests

```text
1. Seed administrator + member.
2. Configure valid embedding profile.
3. Anonymous admin routes = 401.
4. Member admin routes = 403.
5. Member available-domain list initially empty.
6. Admin creates domain.
7. Verify stopped domain row + succeeded create op.
8. Start healthy runtime; member sees domain.
9. Simulate health failure; member no longer sees domain.
10. Stop runtime; member no longer sees domain.
11. Delete stopped + running domains.
12. Verify container, runtime DB, workspace/log root, domain row, ops absent.
13. Deleted read/status/ops/start/stop = 404.
14. Recreate same ID; verify new instance.
15. Old-instance action cannot alter replacement instance.
16. Partial delete failure leaves deleting; retry completes.
17. Referenced profile update/delete conflicts before deletion.
18. Profile becomes eligible after hard delete.
19. Every response contains X-Request-ID.
20. OpenAPI contains no private runtime/resource/secret field.
21. Provider HTTP mock receives no request.
```

### Actual Compose smoke test

```text
Fresh .data
→ start postgres, migrate, API, controller
→ confirm API has no Docker socket
→ confirm controller has no host port
→ create fatigue
→ start fatigue
→ confirm runtime has no host port
→ private health succeeds
→ member sees fatigue
→ delete fatigue
→ confirm container absent
→ confirm runtime DB absent
→ confirm matching .data root absent
→ confirm domain + op rows absent
→ confirm no archive/deleted root exists
→ recreate fatigue successfully
```

---

## 20. Dependencies + Future Contracts

### Phase 1 — Trusted Application Foundation

Depends on:

```text
opaque HttpOnly DB-backed session
server-side authentication
require_admin role enforcement
safe errors
request correlation ID
application database + migration discipline
```

### Phase 2 — Trusted Provider, Model, Parser Configuration

Depends on:

```text
TrustedRuntimeResolver
valid embedding model profiles
embedding-profile purpose validation
profile reference protection
private secret/config resolution
no browser secret exposure
```

### Future document phase

Later document phase may add one primary source document to domain only after Phase 3 provides:

```text
stable domain ID
private runtime identity
member-safe availability
private workspace boundary
hard-delete lifecycle anchor
embedding-profile reference
```

### Future ingestion/indexing phase

Later indexing phase may use domain private runtime + locked embedding profile. Must preserve Phase 3 fencing, prevent ingest work surviving delete.

### Future retrieval/evidence/chat phase

Later retrieval/chat may query only domains `DomainAvailabilityResolver` considers available. Must never bypass server-side availability or expose runtime topology.

---

## 21. Success Metrics

Phase 3 succeeds when:

```text
Admins operate empty-domain lifecycle without Docker access in app API.

Members see only private-runtime healthy + available domains.

One domain = one registry record, one runtime identity, one embedding ref, one op history, one private runtime/storage boundary.

Delete irreversible; leaves no domain-owned container, runtime DB, workspace/log root, registry row, lifecycle record.

Reused public ID cannot collide with delayed old runtime work.

No provider credentials, provider calls, runtime URLs, generated config, deploy secrets in Phase 3 artifacts or browser/API output.

No archive, restore, worker, poller, generic orchestration platform, second source of truth.
```

---

## 22. Final Boundary

```text
Phase 3 delivers:

admin
→ authoritative domain registry
→ immutable embedding-profile reference
→ empty private runtime/database/workspace/log root
→ create/start/stop/status
→ member-safe availability
→ hard delete
→ bounded stale-operation reconciliation

Phase 3 excludes:

documents
→ source files
→ parsing
→ derived artifacts
→ ingestion/indexing
→ vectors/graph/evidence
→ retrieval/chat
→ browser UI
→ provider execution
→ workers/queues/pollers
→ archive/restore
→ repair/recreate actions
→ generic operations platform
```
