# Phase 1 Architecture Diagrams — Junior Dev Guide

ASCII maps for how Phase 1 fits together. Canonical detail: [`ce-phase-1-trusted-application-foundation.md`](../ce-phase-1-trusted-application-foundation.md). Rule cheat sheet: [`p11-core-rules.md`](p11-core-rules.md).

---

## 1. Big picture — what you build

```
  curl / httpx tests / API client
              |
              v
      +-------------------+
      |  Context Engine   |
      |  API (FastAPI)    |
      +-------------------+
              |
              v
      +-------------------+
      |    PostgreSQL     |
      |  users + sessions |
      +-------------------+
```

**Explain:** No React. No Next.js. Client hits HTTP API. API owns auth. DB owns users + sessions. Prove trust with tests, not UI.

**Phase 1 proof chain:**

```
member login
    -> HttpOnly cookie
    -> GET /auth/me = 200
    -> GET /admin/users = 403
admin login
    -> GET /admin/users = 200
logout / revoke
    -> GET /auth/me = 401
```

---

## 2. Docker startup — containers + order

```
  docker compose up --build
           |
           v
  +------------------+
  |    postgres      |  users + sessions DB
  |  (no host port)  |  volume: postgres_data
  +--------+---------+
           | healthy
           v
  +------------------+
  |     migrate      |  alembic upgrade head
  |  (runs once,     |  exits 0
  |   then exits)    |
  +--------+---------+
           | success
           v
  +------------------+
  |       api        |  FastAPI on :8010
  |  lifespan:       |
  |  seed admin      |
  |  from .env       |
  +------------------+
           |
           v
  /health/live  -> 200 (no DB)
  /health/ready -> 200 (DB ok)
```

**Explain:** Three containers only. Postgres first. Migrate second (one-shot). API third. Admin user auto-created from `.env` on API start — no CLI, no manual bootstrap.

**Not in compose:** Redis, workers, Docker socket, extra services.

---

## 3. Code layers — who owns what

```
  HTTP request
       |
       v
  +-----------+     +-------------+     +--------------+
  | api/v1/   | --> |  services/  | --> | repositories/|
  | routes    |     |  business   |     |  SQL only    |
  +-----------+     +-------------+     +--------------+
       ^                    |                    |
       |                    v                    v
  dependencies/       security.py          db/models/
  current_user          errors.py
  require_admin         config.py
```

**Explain:** Route = HTTP in/out only. Service = login, session rules. Repo = DB queries. Route must NOT do SQL + password verify + session create in one fn.

**Bad:**

```
route -> SQL + hash check + cookie  (NO)
frontend checks admin role          (NO)
client sends role in body           (NO)
```

**Good:**

```
route -> AuthenticationService -> SessionRepository -> DB
role always from DB row, never from request
```

---

## 4. DB model — two tables

```
  +---------------------------+         +-----------------------------+
  |          users            |         |       auth_sessions         |
  +---------------------------+         +-----------------------------+
  | id (PK, UUID)             |<--------| user_id (FK, CASCADE)       |
  | username (UNIQUE)         |    1:N  | id (PK, UUID)               |
  | password_hash (Argon2id)  |         | token_hash (UNIQUE, SHA-256)|
  | role: member | admin      |         | created_at                  |
  | is_active                 |         | expires_at                  |
  | created_at                |         | revoked_at (null = alive)   |
  +---------------------------+         +-----------------------------+

  NEVER in DB: raw cookie token
  NEVER in API: password_hash
```

**Explain:** User = identity + role. Session = login proof. Cookie holds random raw token. DB stores SHA-256 hash only. DB leak ≠ instant account takeover.

**Session valid when ALL true:**

```
revoked_at IS NULL
expires_at > now
user exists
user.is_active = true
```

---

## 5. Login flow

```
  Client                          API                         PostgreSQL
    |                               |                               |
    | POST /api/v1/auth/login       |                               |
    | {username, password}          |                               |
    |------------------------------>|                               |
    |                               | find user by username         |
    |                               |------------------------------>|
    |                               |<------------------------------|
    |                               | verify Argon2id hash          |
    |                               | generate random 256-bit token |
    |                               | hash token -> SHA-256         |
    |                               | INSERT auth_sessions          |
    |                               |------------------------------>|
    |                               |                               |
    | 200 {user, sessionExpiresAt}  |                               |
    | Set-Cookie: ce_session=RAW    |  (raw token ONLY in cookie)   |
    |<------------------------------|                               |

  JSON response: NO token, NO accessToken, NO refreshToken
```

**Explain:** Password checked server-side. Success = safe user JSON + HttpOnly cookie. Cookie name `ce_session`. JS cannot read it (`HttpOnly`). Wrong user/pass = same 401 shape (don't leak which field wrong).

---

## 6. Every protected request — session read

```
  Request arrives with Cookie: ce_session=<raw>
              |
              v
       SHA-256(raw) -> token_hash
              |
              v
       lookup auth_sessions by token_hash
              |
      +-------+-------+
      | invalid?      |
      +-------+-------+
              |
    missing / bad / expired / revoked / user disabled
              |
              v
         401 unauthenticated
         (same response — don't say why)

              |
         all checks pass
              v
         CurrentUser { id, username, role }
              |
              v
         route handler runs
```

**Explain:** Every `GET /auth/me`, `GET /admin/users`, etc. re-checks DB session. Role fresh from DB, not from cookie claims. Revoke session in DB -> next request fails.

---

## 7. Role gate — member vs admin

```
                    require_current_user
                            |
              +-------------+-------------+
              |                           |
         no cookie /                   valid session
         bad session                         |
              |                             v
              v                      CurrentUser loaded
           401                              |
                                              |
                              +---------------+---------------+
                              |                               |
                         role=member                      role=admin
                              |                               |
                    GET /auth/me -> 200              GET /auth/me -> 200
                    GET /admin/users                   GET /admin/users
                         -> 403                           -> 200
                    (forbidden)                      (require_admin pass)
```

**Route access matrix:**

```
Route                    | anon | member | admin
-------------------------|------|--------|------
GET  /health/live        |  ok  |   ok   |  ok
GET  /health/ready       |  ok  |   ok   |  ok
POST /auth/login         |  ok  |   ok   |  ok
POST /auth/logout        | 204  |  204   | 204
GET  /auth/me            | 401  |  200   | 200
GET  /admin/users        | 401  |  403   | 200
```

**Explain:** 401 = not logged in. 403 = logged in but wrong role. Admin check = `require_admin` dependency on route. Never trust role from body, query, or frontend state.

---

## 8. Logout flow

```
  POST /api/v1/auth/logout
           |
           v
  find session by cookie hash (if any)
           |
           v
  set revoked_at = now (if found)
           |
           v
  Set-Cookie: ce_session=; Max-Age=0
           |
           v
  204 No Content

  (even if cookie already invalid -> still 204 + clear cookie)
```

**Explain:** Idempotent. Safe for future browser. Old cookie useless after revoke.

---

## 9. Opaque session vs JWT — why this design

```
  JWT approach                    Opaque session (Phase 1)
  ----------------                -------------------------
  token in localStorage           token in HttpOnly cookie
  revoke = hard                   revoke = UPDATE revoked_at
  role baked in token             role read fresh from DB
  XSS can steal token             JS can't read cookie
  extra library/complexity        small app, simple
```

**Explain:** Phase 1 picks DB-backed opaque session. Fits "trusted base" goal. JWT deferred.

---

## 10. Error shape — one contract everywhere

```
  something fails
        |
        v
  +---------------------------+
  |  typed AppError           |
  |  code + safe message      |
  |  + requestId              |
  +---------------------------+
        |
        v
  HTTP status + JSON:

  {
    "error": {
      "code": "unauthenticated | forbidden | ...",
      "message": "safe text only",
      "requestId": "uuid"
    }
  }

  NEVER return: traceback, SQL, DB URL, token, password
```

**Status map:**

```
401 -> unauthenticated   (no/bad session, bad login)
403 -> forbidden         (logged in, not admin)
422 -> validation_failed (bad JSON body)
503 -> service_unavailable (DB down on /health/ready)
500 -> internal_error    (unexpected)
```

**Explain:** Every response gets `X-Request-ID`. Logs use request ID for debug. Client sees safe message only.

---

## 11. Admin bootstrap — no CLI

```
  .env
  SEED_ADMIN_USERNAME=admin
  SEED_ADMIN_PASSWORD=change-me
           |
           v
  API lifespan on startup
           |
           v
  UserRepository.ensure_seed_admin()
           |
           v
  upsert admin row (idempotent)
  sync password hash from .env
           |
           v
  ready to serve

  members for tests -> test fixtures insert DB directly
  operators -> change .env + restart API to rotate admin password
```

**Explain:** No `context-engine` CLI. No user-create HTTP route in Phase 1. Admin from env. Test members from fixtures only.

---

## 12. Build order — don't skip steps

```
  Step 1: skeleton
  (compose, health, request-id middleware)
      |
      v
  Step 2: DB + migration + seed admin
  (users, auth_sessions, alembic 0001)
      |
      v
  Step 3: passwords + sessions
  (Argon2id, login/logout/me, cookie)
      |
      v
  Step 4: role gate
  (require_admin, GET /admin/users)
      |
      v
  Step 5: contract + tests
  (OpenAPI snapshot, pytest green)
```

**Explain:** Each step has curl/pytest checks in foundation doc §15. Jump ahead = rework.

---

## 13. Phase boundary — in vs out

```
  PHASE 1 (build now)              NOT PHASE 1 (defer)
  -------------------              --------------------
  users                            Next.js / React
  sessions                         JWT / localStorage
  login/logout/me                  Redis / RQ / Celery
  member vs admin gate             domains / documents
  GET /admin/users (proof)         LightRAG / chat
  typed errors                     provider settings
  docker compose + postgres        user management UI
  pytest                           operator CLI
```

**Explain:** Phase 1 = trust layer. Everything else stacks on top later. Future browser uses same API — still no token in JS, still server-side role checks.

---

## 14. Future browser (not now) — same contract

```
  [Browser - LATER]
       |
       | POST /auth/login (form)
       v
  browser auto-stores HttpOnly cookie
       |
       | GET /auth/me
       v
  render username + role from API response
       |
       | admin pages call /admin/*
       v
  server still enforces require_admin

  browser must NOT:
  - read ce_session cookie
  - store token in localStorage
  - send role in request body
```

**Explain:** Phase 1 proves API with httpx. Browser comes later, consumes identical endpoints.

---

## Junior cheat sheet

| If you think... | Actually... |
|-----------------|-------------|
| "Put JWT in localStorage" | HttpOnly cookie + DB session |
| "Store raw token in DB" | SHA-256 hash only |
| "Check admin in React" | `require_admin` on server |
| "Return token in login JSON" | Cookie only |
| "Add Redis for sessions" | Postgres enough for Phase 1 |
| "Build login page now" | httpx tests first |
| "Create users via API" | admin from `.env`; members in test fixtures |

---

## Mental model (one line)

**Browser is dumb display (later). API is brain. Postgres is memory. Cookie is key. Admin from `.env` at startup — no CLI. Role lives in DB; admin check runs on server every time.**

---

## Related docs

| Doc | Purpose |
|---|---|
| [`p11-core-rules.md`](p11-core-rules.md) | Rule cheat sheet |
| [`p13-legacy-greenfield-architecture-review.md`](p13-legacy-greenfield-architecture-review.md) | Legacy vs greenfield review, rate-limit analysis, plan amendments |
