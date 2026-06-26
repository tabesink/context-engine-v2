# Domain Lifecycle State

Authoritative lifecycle + health state for a **Knowledge Domain**, stored on PostgreSQL `domains` row. Drives admin visibility, member eligibility, and transition fencing.

Phase 3 only. Not document/index status — that arrives in later phases.

## Language

### Domain lifecycle state

Persisted enum on `domains.lifecycle_state`. Describes admin-requested lifecycle position and in-flight transitions.

```ts
type DomainLifecycleState =
  | "provisioning"
  | "stopped"
  | "starting"
  | "running"
  | "stopping"
  | "deleting"
  | "failed"
  | "archived";
```

_Avoid_: status (ambiguous with health or document pipeline), phase, mode

### Domain health state

Separate enum on `domains.health_state`. Describes last bounded private LightRAG health observation.

```ts
type DomainHealthState = "unknown" | "healthy" | "unhealthy";
```

_Avoid_: conflating with lifecycle — container can be `running` + `unhealthy`

### Available

Derived eligibility flag — not a stored enum. **Domain availability resolver** computes it for member routes.

```text
available =
  lifecycle_state == "running"
  AND health_state == "healthy"
  AND last_health_checked_at fresh (< DOMAIN_STATUS_FRESH_SECONDS)
```

_Avoid_: treating Docker “running” or lifecycle `running` alone as available

### Transitional state

Short-lived fence state during controller work: `provisioning`, `starting`, `stopping`, `deleting`. Conflicting admin action → `409 domain_busy` while fresh.

_Avoid_: background poller to settle transitions — Phase 3 reconciles on next admin status/action only

## Two axes — lifecycle vs health

| Axis | Question it answers | Owner |
|------|---------------------|-------|
| `lifecycle_state` | What lifecycle action is domain in? | **Domain lifecycle service** + DB row |
| `health_state` | Did private runtime pass bounded `/health`? | Controller probe → lifecycle service writes safe result |

Member list uses **both** plus freshness — not lifecycle alone.

## State reference

| State | Meaning | Container | Typical health |
|-------|---------|-----------|----------------|
| `provisioning` | Create in flight — storage prep only | none | n/a → ends `unknown` |
| `stopped` | Registered, storage ready, runtime off | none | `unknown` |
| `starting` | Start in flight — boot container + health probe | starting | n/a |
| `running` | Start succeeded; runtime expected up | running | `healthy` or `unhealthy` |
| `stopping` | Stop in flight | stopping | n/a |
| `deleting` | Archive delete in flight | tearing down | n/a |
| `failed` | Last action failed or ambiguous reconcile | varies | often `unhealthy` |
| `archived` | Terminal — safe archive delete done | none | n/a |

## `provisioning` vs `starting` — do not collapse

Different admin actions. Different controller calls. Different end states.

```
CREATE (provisioning)                    START (starting)
---------------------                    ------------------
POST /admin/domains                      POST /admin/domains/{id}/start
controller provision                     controller start
  mkdir workspace/logs                     create/start container
  CREATE DB lightrag_<id>                  private /health probe
  NO container                             NO storage creation
-> stopped + unknown                      -> running + healthy (success)
```

| | `provisioning` | `starting` |
|---|----------------|------------|
| User action | create domain | start domain |
| Controller op | `provision` | `start` |
| Work | disk + empty DB | Docker + health |
| Success terminal | `stopped` | `running` |
| Member visible | no | yes (if healthy + fresh) |
| Operation type | `domain_create` | `domain_start` |

**Why separate:** domain can exist parked (`stopped`) without container cost/risk. Create failure ≠ start failure. `provision` idempotent without booting runtime. Delete allowed from `provisioning` if create stalls.

UI may chain create+start — state machine still keeps both steps.

## Valid transitions

```
create:     absent -> provisioning -> stopped | failed

start:      stopped | failed -> starting -> running | failed
            (running + healthy + start again -> idempotent success)

stop:       running | failed -> stopping -> stopped | failed
            (stopped + stop again -> idempotent success)

delete:     provisioning | stopped | running | failed
            -> deleting -> archived | failed

archived:   terminal — no start, stop, available, or ID reuse
```

**Forbidden:** `archived -> *`, `deleting -> start|stop`, `starting -> start`, `stopping -> stop`, permanent delete.

## Transition fencing

```
1. Short TX: lock row, reject bad state, insert operation_records, set transitional state, commit
2. Controller work (Docker/HTTP) — OUTSIDE transaction
3. Short TX: lock row, write terminal lifecycle + health, finalize operation, commit
```

Never hold DB transaction open during controller call.

**Stale transition** (age > `DOMAIN_LIFECYCLE_TIMEOUT_SECONDS`): next admin status/action runs bounded controller inspect → settle terminal state or mark `failed` with `lifecycle_timeout`. Not a worker. Not autonomous repair.

## Relationships

- **Domain lifecycle service** — sole writer of lifecycle/health on `domains` row during mutations.
- **Domain availability resolver** — reads lifecycle + health + freshness; sole member eligibility owner.
- **Domain lifecycle controller** — returns runtime observation; does not write application DB.
- **Operation records** — one row per lifecycle attempt; pairs with transitional states.

## What lifecycle state is not

| Not this | Why |
|----------|-----|
| Document ingest/index status | Phase 4+ — do not mirror in `domains` |
| Docker status alone | Process alive ≠ `available` |
| Frontend optimistic UI state | Server row is truth |
| Container ID / runtime URL | Derived in controller; never stored on domain row |

## Example dialogue

> **Dev:** "Domain is `running` — why isn't it in member list?"
> **Domain expert:** "Check **health_state** and **last_health_checked_at**. `available` needs `running` + `healthy` + fresh observation. `running` + `unhealthy` = admin-visible, member-hidden."

> **Dev:** "Can we merge `provisioning` into `starting`?"
> **Domain expert:** "No. **Provisioning** = storage prep on create, ends **stopped**, no container. **Starting** = boot runtime on separate admin action. Collapsing loses parked domain and mixes audit ops (`domain_create` vs `domain_start`)."

> **Dev:** "Create returned 200 — why `lifecycleState: stopped` not `running`?"
> **Domain expert:** "Create only **provisions**. Admin must **start** separately. By design."

## Canonical references

- [`ce-p3-knowledge-domains-runtime-lifecycle.md`](../ce-p3-knowledge-domains-runtime-lifecycle.md) — §6, §8.5, §9
- [`p32-architecture-diagrams.md`](../p3/p32-architecture-diagrams.md) — §8 lifecycle diagram, create/start flows
- [`domain-control-token.md`](domain-control-token.md) — internal controller auth

## Flagged ambiguities

- **`failed`** is recoverable entry point for `start` — not always operator-visible “broken forever” until delete.
- **`archived`** retains DB row + reserved ID — not hard delete; excluded from active lists.
- **Freshness** (`DOMAIN_STATUS_FRESH_SECONDS`) is deployment config — stale health triggers bounded refresh on member list, not a poller.
- Phase 5+ adds indexing lock on embedding profile — lifecycle states unchanged; do not add document-status values to this enum.
