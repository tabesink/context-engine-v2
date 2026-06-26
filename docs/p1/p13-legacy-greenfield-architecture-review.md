# Phase 1 — Legacy vs Greenfield Architecture Review

Compares the legacy reference codebase (`.references/code/app`, v1 snapshot) against the greenfield Phase 1 plan ([`ce-p1-trusted-application-foundation.md`](../ce-p1-trusted-application-foundation.md)).

**Review date:** 2026-06-26  
**Method:** Static source and plan review (no runtime execution)  
**Legacy basis:** Production-readiness review in [`.references/review/context-engine-review.md`](../../.references/review/context-engine-review.md)  
**Review template:** [`.prompts/legacy-greenfield-rebuild-architecture-review.md`](../../.prompts/legacy-greenfield-rebuild-architecture-review.md)

At review time, no greenfield implementation existed (`backend/` absent). This document evaluates whether the Phase 1 plan is a cleaner, lower-entropy foundation that fixes legacy auth gaps without losing essential capabilities.

---

## 1. Executive Assessment

### Is the greenfield rebuild materially better (for Phase 1 scope)?

**Yes.** The Phase 1 plan directly addresses legacy P1 auth findings (JWT in `localStorage`, no logout/revocation) and establishes boundaries the legacy system never had: API versioning, typed errors, minimal Compose, no Redis/workers.

### Does it preserve the core product correctly?

**Yes, for Phase 1 intent.** Scope is "trusted empty API" — login, session, role gate, seed admin — with everything else deferred. The shared-workspace model (admin vs authenticated member) is preserved.

### Highest-risk gaps before Phase 1 replaces legacy auth

| Risk | Why |
|------|-----|
| Role rename `user` → `member` | Legacy uses `UserRole.USER = "user"`. Greenfield uses `"member"`. Future browser port must map or migrate. |
| Route/API contract break | Legacy: unversioned `/auth/*`, full CRUD at `/admin/users`. Greenfield: `/api/v1/auth/*`, read-only `GET /admin/users`. |
| Seed admin demotion logic dropped | Legacy `ensure_admin` demotes other admins to `user`. Phase 1 plan only upserts one admin — stale admin rows could persist if DB is reused. |
| No CSRF/origin rules yet | Correctly deferred, but browser cutover needs explicit write-protection before cross-origin deployment. |
| Username column naming | Legacy stores login in `users.email`; Phase 1 uses `username`. Clean break is fine; legacy DB migration is not defined. |

### Verdict

Phase 1 plan is the right reset. It is not cutover-ready against legacy today because nothing is built yet, and several contract differences must be tracked for later phases.

---

## 2. Product and Functional Parity Matrix

| Area / Workflow | Legacy Behavior | Greenfield (Phase 1 Plan) | Assessment | Required Action |
|---|---|---|---|---|
| Login | JWT in JSON + HttpOnly cookie with same JWT | HttpOnly opaque cookie only; no token in JSON | Intentional improvement | Document contract for future browser; no Bearer path |
| Session persistence | JWT stateless; no DB sessions table | `auth_sessions` table; SHA-256 hash of token | Intentional improvement | Implement as specified |
| Logout | Client clears `localStorage`; `authApi.logout()` is no-op | `POST /auth/logout` revokes session + clears cookie | Intentional improvement | Must implement server route |
| Session revocation | Impossible until JWT expires | `revokedAt` column; immediate 401 | Intentional improvement | Add integration test |
| Auth transport | Bearer from `localStorage` and cookie | Cookie only | Intentional improvement | Future client must not use localStorage |
| Role model | `admin` / `user` | `admin` / `member` | Product/design drift (minor) | Record in phase handoff; decide migration vs clean DB |
| Admin bootstrap | `scripts/seed_admin.py` via deploy scripts | Lifespan `ensure_seed_admin` on API startup | Intentional improvement | Remove CLI dependency |
| Admin user list | `GET /admin/users` → list | `GET /api/v1/admin/users` → list | Neutral | Version prefix only |
| Admin user CRUD | Full create/update/reset/delete | **Deferred** — fixtures only for members | Legacy debt intentionally not carried forward | Add in later phase with admin UI |
| Current user | `GET /auth/me` → `UserResponse` | `GET /api/v1/auth/me` → user + `sessionExpiresAt` | Intentional improvement | Richer, safer contract |
| Health | `/health`, `/health/readiness` (multi-service) | `/health/live`, `/health/ready` (DB only) | Intentional improvement | Correct for Phase 1 scope |
| Error shape | FastAPI `detail` string / mixed | Typed `{ error: { code, message, requestId } }` | Intentional improvement | Implement globally |
| API versioning | None (`/auth/login`) | `/api/v1/*` | Intentional improvement | All future routes under v1 |
| CORS | Enabled in `main.py` | Deferred (no browser) | Intentional improvement | Add before browser phase |
| Rate limiting | In-memory per-path limits in middleware | Not in Phase 1 | Incomplete migration (acceptable) | See [Rate limiting analysis](#rate-limiting-analysis) |
| Password hashing | bcrypt (+ legacy pbkdf2 migration) | Argon2id | Intentional improvement | No legacy hash migration in Phase 1 |
| Compose stack | postgres + redis + api + worker + poller + migrate + control plane | postgres + migrate + api only | Intentional improvement | Correct YAGNI for Phase 1 |

---

## 3. Architecture Comparison

| Layer | Legacy Design | Greenfield Design | Better / Worse / Neutral | Reasoning |
|---|---|---|---|---|
| Frontend | Next.js; JWT in `localStorage`; dual auth; fake logout | No browser in Phase 1 | Better | Eliminates XSS token exposure and auth split-brain |
| API surface | Monolithic `app/` with 15+ route groups; unversioned | Thin `backend/app/api/v1/` with auth, admin proof, health | Better | Clear boundary; junior-friendly layout |
| Auth model | JWT (python-jose); role embedded in token | Opaque session + DB lookup; role from DB each request | Better | Revocation; no client-readable claims |
| Authorization | `require_admin` on `UserRow`; role from JWT | `require_admin` on `CurrentUser`; role from DB | Better | Role changes take effect immediately |
| Database | `users` only; login field named `email` | `users` + `auth_sessions`; field `username` | Better | Explicit session ownership; cleaner naming |
| Repositories | `storage/repositories/` mixed with app | `db/repositories/` — queries only | Better | Clearer layering |
| Services | Auth logic in routes + security module | `AuthenticationService` + `SessionService` | Better | Routes stay thin |
| Errors | Raw `HTTPException(detail=...)` | Typed error contract + handler | Better | Consistent client contract |
| Config | 80+ settings in one `Settings` class | Minimal Phase 1 env vars | Better | YAGNI |
| Workers | RQ worker + status poller + Redis | None | Better | Out of Phase 1 scope |
| Deployment | Multi-service Compose; Docker-socket control plane on :8011 | 3 services; no socket | Better | Avoids P0 control-plane defect entirely |
| Seed admin | External CLI + demote stale admins | Lifespan upsert only | Worse (one gap) | Copy demotion logic into `ensure_seed_admin` |

---

## 4. Findings by Priority

### P1-001 — No server logout or session revocation (legacy)

| Field | Value |
|---|---|
| Priority | Blocker (for any auth cutover) |
| Classification | Functional regression (in legacy) |
| Evidence | Legacy `auth.py` has login + me only; client `authApi.logout()` resolves immediately; token in `localStorage` |
| Why it matters | Sessions survive "logout"; XSS can steal bearer tokens |
| Recommendation | Phase 1 plan fixes this — primary validation target |
| Fix before cutover | Yes |

### P1-002 — Dual auth mode: Bearer + cookie with JWT in JSON

| Field | Value |
|---|---|
| Priority | High |
| Classification | Architecture regression (legacy) |
| Evidence | `deps.py` accepts OAuth2 Bearer or cookie; `auth.py` returns `TokenResponse(access_token=...)` and sets cookie with same JWT |
| Recommendation | Phase 1 "no token in JSON" rule is correct. Do not reintroduce Bearer for browser |
| Fix before cutover | Yes |

### P1-003 — Role enum drift: `user` vs `member`

| Field | Value |
|---|---|
| Priority | Medium |
| Classification | Product/design drift |
| Evidence | Legacy `UserRole.USER = "user"`; Phase 1 `member` / `admin` |
| Recommendation | Keep `member` in greenfield. Document in handoff; add migration note if importing legacy DB |
| Fix before cutover | Before browser phase, not Phase 1 |

### P1-004 — Legacy admin user management deferred

| Field | Value |
|---|---|
| Priority | Medium |
| Classification | Legacy debt intentionally not carried forward |
| Evidence | Legacy `users.py` has list/create/patch/reset/delete; Phase 1 only `GET /admin/users` |
| Recommendation | Correct for Phase 1. Test fixtures for members is enough |
| Fix before cutover | Before replacing legacy admin UI |

### P1-005 — Seed admin stale-admin demotion missing from plan

| Field | Value |
|---|---|
| Priority | Medium |
| Classification | Incomplete migration |
| Evidence | Legacy `UserRepository.ensure_admin` demotes other admins to `user`. Phase 1 plan only upserts seed admin |
| Recommendation | Add to `ensure_seed_admin`: demote other `role=admin` rows to `member` |
| Fix before cutover | Yes, before any legacy DB import |

### P1-006 — Login field naming: `email` vs `username`

| Field | Value |
|---|---|
| Priority | Low |
| Classification | Intentional improvement |
| Recommendation | Greenfield clean DB — no action for Phase 1. Migration script only if reusing legacy users |

### P1-007 — Error contract inconsistency

| Field | Value |
|---|---|
| Priority | Medium |
| Classification | Intentional improvement |
| Recommendation | Implement Phase 1 contract from day one; never mix shapes |

### P1-008 — Health endpoint rename

| Field | Value |
|---|---|
| Priority | Low |
| Classification | Intentional improvement |
| Evidence | Legacy `/health/readiness`; Phase 1 `/health/ready` (DB-only) |
| Recommendation | Update ops docs when greenfield ships |

### P1-009 — No rate limiting in Phase 1

| Field | Value |
|---|---|
| Priority | Low |
| Classification | Legacy debt intentionally not carried forward (for now) |
| Recommendation | Accept for dev/pilot; add login rate limit before external exposure. See below |

### P1-010 — CSRF/origin protection deferred

| Field | Value |
|---|---|
| Priority | Medium (future) |
| Classification | Incomplete migration (planned) |
| Evidence | Phase 1 §19 defers CORS/CSRF until browser exists |
| Recommendation | Add to Phase 2 browser checklist |
| Fix before cutover | Before separate-origin browser deployment |

---

## 5. Unnecessary Complexity to Remove

Do **not** carry these legacy pieces into Phase 1:

| Legacy artifact | Why exclude |
|---|---|
| `python-jose` / JWT encode-decode | Replaced by opaque sessions |
| `OAuth2PasswordBearer` in deps | No Bearer auth path |
| `TokenResponse` with `access_token` | Violates cookie-only contract |
| `localStorage` token in client | Out of scope (no client) |
| `scripts/seed_admin.py` + compose run | Lifespan seed replaces it |
| Redis, RQ, worker, poller in Compose | No background work yet |
| CORS middleware | No browser yet |
| 80+ config settings | YAGNI |
| bcrypt + pbkdf2 password migration stack | Greenfield uses Argon2id only |
| In-memory rate limit buckets | Optional later |
| `ReadinessService` multi-service probe | Phase 1 DB-only readiness is enough |

Do **not** add in Phase 1: permission frameworks, JWT refresh tokens, Redis session store, CLI operator tools, placeholder Next.js app.

---

## 6. Cutover Readiness

### Safe to replace now (once Phase 1 is implemented)

- Auth/session foundation for API-only clients (curl, httpx tests, future browser)
- Seed admin bootstrap (`.env` + restart)
- Admin vs member authorization gate
- Health probes for Compose orchestration
- Typed error contract as the single API error shape

### Must be migrated or rebuilt first

| Legacy capability | Greenfield phase |
|---|---|
| Browser login UI | Phase 2+ (browser) |
| Admin user CRUD | Later phase with admin UI |
| Documents, domains, LightRAG, chat | Phases 3–6 per [development plan](../ce-development-plan.md) |
| JWT → session migration | N/A if clean DB; otherwise one-time migration script |
| Client API paths (`/auth/*` → `/api/v1/auth/*`) | Browser rewrite |
| Role value `user` → `member` | Client + any imported data |

### Legacy behavior to deliberately retire

- JWT in JSON response and `localStorage`
- Bearer token as primary browser auth
- Client-side logout without server revocation
- `scripts/seed_admin.py` as required bootstrap step
- Fake logout in `authApi.logout()`
- Dual readiness at `/health/readiness` with service matrix

### Lean ordered remediation plan

```text
Phase 1 implementation:
  1. Scaffold backend/ per plan layout
  2. Migration 0001: users + auth_sessions
  3. Argon2id + opaque session + cookie-only login
  4. POST /auth/logout with revocation
  5. require_current_user + require_admin
  6. GET /api/v1/admin/users proof route
  7. Lifespan ensure_seed_admin (+ demote stale admins)
  8. Typed errors + request ID middleware
  9. Integration tests per Phase 1 §16.2
  10. OpenAPI snapshot test

Before browser attach (Phase 2 prep):
  11. CORS + CSRF/origin on write routes
  12. Login rate limiting
  13. COOKIE_SECURE enforcement in staging/prod

Before legacy auth cutover:
  14. Confirm no accessToken in any response
  15. Confirm revoked session returns 401 on /auth/me
  16. Document role mapping user→member for client team
```

---

## 7. Server-Revocable Session — What It Entails

Phase 1 replaces legacy JWT with a **server-revocable opaque session**. Concretely:

```text
Login:
  random token (256-bit+) → SHA-256 → stored in auth_sessions.token_hash
  raw token → HttpOnly cookie only (never JSON, never DB, never logs)

Every request:
  read cookie → hash → lookup auth_sessions
  valid iff: not revoked, not expired, user active

Logout:
  set revokedAt on matching session row
  clear cookie
  subsequent /auth/me → 401

Disable user:
  isActive=false → session resolve fails → 401 immediately
  (no waiting for JWT expiry)
```

**What legacy lacked:** JWT in `localStorage` + cookie; no `auth_sessions` table; no server logout; revocation impossible until token expiry.

**What Phase 1 must prove in tests:**

1. Login JSON has no `accessToken` / `token` field.
2. Logout → old cookie → `GET /auth/me` = 401.
3. Revoked session in DB → 401 even if cookie still present.
4. Disabled user → 401 on next request.

---

## 8. Rate Limiting Analysis

### Legacy behavior

Legacy `main.py` applies in-memory rate limiting to selected POST paths including `/auth/login` (300 requests per 60 seconds per client IP by default). Buckets live in process memory — lost on restart, not shared across API replicas.

### Should Phase 1 include rate limiting?

**No — not in Phase 1 implementation.**

| Factor | Assessment |
|---|---|
| Phase 1 has no browser | Attack surface is curl/tests on local dev port |
| Target users | 5–10 internal users on trusted network |
| Auth cost | Argon2id verify is intentionally slow — natural throttle |
| Complexity cost | In-memory buckets add middleware + config without durable guarantee |
| Legacy buckets | Process-local; not production-grade anyway |

### When to add it

| Trigger | Action |
|---|---|
| Browser login form ships (Phase 2+) | Add login rate limit — start with same in-memory approach as legacy or reverse-proxy limit |
| API exposed beyond trusted LAN | Rate limit `POST /auth/login`; consider proxy-level limits |
| Multiple API replicas | Replace in-memory buckets with Redis or edge/proxy limiting |
| Brute-force incident or audit requirement | Prioritize before external exposure |

### Recommended minimum (when browser arrives)

```text
POST /api/v1/auth/login:
  ~10–30 attempts per IP per 5 minutes
  return 429 with typed error + Retry-After
```

Do not add rate limiting to Phase 1 scope. Document the decision and add to Phase 2 browser checklist.

---

## 9. Plan Amendments from This Review

Apply these updates to the Phase 1 plan before or during implementation:

1. **`ensure_seed_admin`** — demote other `admin` rows to `member` (copy from legacy `UserRepository.ensure_admin`).
2. **Handoff note** — record `user` → `member` rename for future browser work.
3. **Non-negotiable** — no Bearer auth, no token in JSON response (fixes legacy RAG-003).

---

## Related docs

| Doc | Purpose |
|---|---|
| [`ce-p1-trusted-application-foundation.md`](../ce-p1-trusted-application-foundation.md) | Canonical Phase 1 implementation plan |
| [`p11-core-rules.md`](p11-core-rules.md) | Junior dev rule cheat sheet |
| [`p12-architecture-diagrams.md`](p12-architecture-diagrams.md) | ASCII architecture diagrams |
| [`.references/review/context-engine-review.md`](../../.references/review/context-engine-review.md) | Legacy production-readiness review |
| [`ce-development-plan.md`](../ce-development-plan.md) | Full greenfield phase map |
