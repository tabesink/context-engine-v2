# DB Mirror Row (Legacy)

**Legacy-only concept.** Phase 3 greenfield retires it. Documented so juniors can read old code and architecture reviews without treating the mirror as source of truth.

In legacy Context Engine, each LightRAG domain had domain facts stored in **multiple places**. The **DB mirror row** is the Postgres copy in `lightrag_domains` — secondary to the JSON manifest file, updated after manifest/files/Docker work so admin UI and SQL queries could read domain state without parsing the manifest on every request.

Phase 3 replaces this with a single canonical `domains` row. No manifest. No `desired_manifest` metadata blob. No mirror drift.

## Language

### DB mirror row

Row in legacy table `lightrag_domains`. Copies lifecycle state, health, and a full domain config snapshot (`metadata.desired_manifest`) that already lives in the JSON manifest.

_Avoid_: calling it canonical, source of truth, or "the domains table" — in legacy, manifest service owns lifecycle; DB row follows.

### JSON manifest

Legacy file-backed store (`DomainManifestStore`) holding the full runtime domain object — host port, service name, container identity, provider snapshots, status strings. **Primary owner** in legacy.

_Avoid_: treating manifest + DB mirror as two equal sources — manifest wins when code reconciles; DB is read-model copy.

### desired_manifest

JSON blob inside `lightrag_domains.metadata`. Duplicate of manifest contents. Admin routes rehydrate a domain object from it via `_domain_from_db_desired_state`.

_Avoid_: storing this in greenfield `domains` — P3 uses typed columns only.

## What the row holds

| Field | Legacy use |
|-------|------------|
| `state` | Lifecycle strings: `configuring`, `configured`, `running`, `stopped`, `failed`, `archiving`, `deleted`, etc. |
| `health_status`, `error_message` | Last health probe / failure summary for admin UI |
| `display_name` | Admin-visible label |
| `metadata.desired_manifest` | Full domain config JSON — mirror of manifest |
| `metadata.host_port`, `metadata.service_name` | Runtime wiring exposed to admin diagnostics |
| `metadata.provider_artifact` | Provider snapshot copy for UI/diagnostics |

Legacy rehydration path:

```text
lightrag_domains row
  -> metadata.desired_manifest
  -> LightRAGDomain.model_validate(...)
  -> admin list/status responses
```

## When the mirror row is written

Mirror updates happen **after** manifest and generated artifacts are written — never as the first write in a lifecycle step.

```text
CREATE
  POST /admin/lightrag-domains
  -> paths, Postgres, domain.env, manifest, generated Compose
  -> DB mirror row: configuring / configured

START
  POST /admin/lightrag-domains/{id}/start
  -> rewrite domain.env + Compose, docker compose up, health probe
  -> manifest status mutation
  -> DB mirror: running / failed

STOP
  POST /admin/lightrag-domains/{id}/stop
  -> docker compose stop
  -> DB mirror: stopped / failed

DELETE
  DELETE /admin/lightrag-domains/{id}
  -> DB mark_archiving -> service.remove -> manifest removal -> ...
  -> DB mark_deleted
```

Think: **manifest drives work; DB row records what UI should show.**

## Why legacy had it

| Need | Mirror row role |
|------|-----------------|
| Admin domain list | Fast SQL `SELECT` with state filter — no manifest file scan |
| Member eligibility / access checks | Query `lightrag_domains.state` without loading JSON manifest |
| Health in UI | Persist `health_status` + `error_message` on row |
| Recovery / diagnostics | Rebuild domain view from `desired_manifest` when manifest path awkward |

Reasonable as a **read model**. Problem: legacy also treated it as a second config store and let it drift from manifest, Compose, and `domain.env`.

## Why P3 retires it (P3-002)

Legacy had **four representations** of the same domain:

```text
JSON manifest          <- lifecycle boss
lightrag_domains row   <- mirror (state + desired_manifest again)
generated Compose      <- derived runtime spec
domain.env             <- derived secrets + runtime config
```

Partial failure on any step → stores disagree. No single lock spans manifest file + DB row + Docker + filesystem.

**P3 fix:**

```text
domains table          <- only canonical domain facts
domain_operations      <- only lifecycle work history
Controller             <- derives resource names/config from public ID + private instance UUID
No manifest, no generated Compose, no domain.env
```

Greenfield lifecycle state lives on [`domain-lifecycle-state.md`](domain-lifecycle-state.md) — one row, typed columns, domain lifecycle service as sole writer during mutations.

## Relationships

- **DomainManifestStore (legacy)** — primary lifecycle owner; mirror row updated to match.
- **LightRAGDomainRepository (legacy)** — upserts mirror row on create/start/stop/delete.
- **lightrag_admin routes (legacy)** — writes `desired_manifest` into metadata; reads row for list/status.
- **Domain lifecycle service (P3)** — replaces both manifest and mirror; writes canonical `domains` row directly.
- **Domain availability resolver (P3)** — reads canonical row; no manifest rehydration.

## What a DB mirror row is not

| Not this | Why |
|----------|-----|
| Canonical domain store (legacy) | Manifest file owns lifecycle; row is secondary copy |
| Canonical domain store (P3) | P3 `domains` row is truth — different table, no mirror pattern |
| Container runtime state | Docker truth can differ from mirror after partial failure |
| Document/index status | Domain lifecycle only — not ingest pipeline |
| Safe place for secrets | Legacy also put provider snapshots in metadata; greenfield never stores decrypted secrets on domain row |

## Example dialogue

> **Dev:** "UI says domain `running` but container is stopped — which is wrong?"
> **Domain expert:** "Could be either. Legacy updates manifest first, then mirror row. Check manifest JSON, Docker, **and** `lightrag_domains.state`. Disagreement = mirror drift (P3-002)."

> **Dev:** "Why is full config in `metadata.desired_manifest`?"
> **Domain expert:** "Legacy copied manifest into DB so admin routes could SQL-list domains and rehydrate without reading the file every time. Duplicate storage — intentional read model, accidental second source of truth."

> **Dev:** "P3 create — do we still write a mirror row after manifest?"
> **Domain expert:** "No manifest, no mirror. **Domain lifecycle service** writes one `domains` row in a short transaction. Controller derives runtime artifacts from ID + instance UUID."

> **Dev:** "Can I query `lightrag_domains` in greenfield?"
> **Domain expert:** "Table retired. Use `domains.lifecycle_state`, `domains.health_state`, and **domain availability resolver** for member eligibility."

## Canonical references

- [`p33-legacy-greefield-architecture-review.md`](../p3/p33-legacy-greefield-architecture-review.md) — §3 legacy flows, §5 DB read model, P3-002 finding
- [`domain-lifecycle-state.md`](domain-lifecycle-state.md) — greenfield replacement (single canonical row)
- [`ce-p3-knowledge-domains-runtime-lifecycle.md`](../ce-p3-knowledge-domains-runtime-lifecycle.md) — P3 domain model and lifecycle contract

## Flagged ambiguities

- **"DB mirror row"** names the legacy *pattern*, not a greenfield column or table — P3 docs say "DB only canonical facts" meaning no second copy elsewhere.
- Legacy **`configured` vs `running`** and many other state strings differ from P3's smaller `lifecycle_state` enum — do not map 1:1 when porting tests or UI.
- **`desired_manifest` in metadata** is not the same as greenfield storing a controller payload — P3 explicitly forbids mirroring runtime config JSON on the domain row.
- Delete in legacy often leaves **`deleted`/`archived` row** plus archive filesystem root; P3 hard delete targets row absence after verified resource cleanup — different terminal contract.
