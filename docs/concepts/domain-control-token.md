# Domain Control Token

Deployment-held shared secret that authenticates **Context Engine API → Domain Lifecycle Controller** calls on the private internal network. Not user auth.

## Language

### Domain control token

Long random value in `DOMAIN_CONTROL_TOKEN`. Same value in API and controller process environment. Sent as `X-Domain-Control-Token` on every internal controller request.

_Avoid_: API key (ambiguous with provider keys), session token, admin token

### Domain lifecycle controller

Private service with Docker Engine access and host `.data` mount. Executes five fixed actions: `provision`, `start`, `stop`, `remove`, `inspect`. No published host port. Does not validate user sessions.

_Avoid_: runtime API, LightRAG admin API, microservice platform

### Domain controller client

API-side HTTP client that calls internal controller endpoints. Attaches domain control token and request correlation ID. Maps controller responses to safe DTOs.

_Avoid_: direct Docker calls from routes or lifecycle service

## Purpose

Controller holds highly privileged access (Docker socket, filesystem, per-domain DB provision/drop). Browser-facing API must not mount Docker socket.

Two separate gates:

1. **User gate** — Phase 1 session + `require_admin` on admin domain routes (who may request lifecycle action).
2. **Service gate** — domain control token (only our API may invoke controller).

Token does not replace admin auth. Admin curl → API checks session/role first → API calls controller with token.

## How it works

```
Admin client
    -> POST /api/v1/admin/domains/{id}/start  (session cookie)
API
    -> require_admin
    -> DomainLifecycleService
    -> DomainControllerClient
    -> POST http://domain-controller:8020/internal/v1/domains/{id}/start
       Header: X-Domain-Control-Token: <DOMAIN_CONTROL_TOKEN>
       Header: X-Request-ID: <correlation id>
Controller
    -> constant-time token compare
    -> pass: fixed Docker/storage action for validated domain ID
    -> fail: reject (no lifecycle work)
```

## Configuration

| Setting | Where | Rule |
|---------|-------|------|
| `DOMAIN_CONTROL_TOKEN` | API + controller `.env` | Required; same value both processes |
| `DOMAIN_CONTROL_URL` | API only | Private Compose address, e.g. `http://domain-controller:8020` |

Generate once per deployment. Rotate by updating both services together.

## Rules

- Present only in API and controller environment — never browser, OpenAPI, logs, or API responses.
- Constant-time comparison on controller.
- Internal Compose network only; controller has no published host port.
- Controller accepts no user session or browser cookie.
- Missing or wrong token → controller rejects; API maps to safe `runtime_unavailable` (or equivalent), not raw controller detail.

## Relationships

- **Domain lifecycle service** orchestrates domain state; calls **Domain controller client**; never touches Docker directly.
- **Domain controller client** sends **Domain control token**; never reads user DB for auth.
- **Domain lifecycle controller** trusts token only; never reads application DB or decrypts Phase 2 provider credentials.
- Phase 1 session auth unchanged — token is an additional internal boundary, not a replacement.

## What it is not

| Not this | Why |
|----------|-----|
| Admin login token | Users never send this; admin uses session cookie to API |
| Provider API key | Phase 2 credentials stay in encrypted `provider_configs`; not copied to controller |
| LightRAG runtime auth | Empty Phase 3 runtime uses health-only bootstrap; no provider secret in controller env for domain start |
| Public API credential | No client-facing route exposes or accepts this header |

## Example dialogue

> **Dev:** "Why not let admin POST directly to domain-controller?"
> **Domain expert:** "Controller is not browser-reachable and ignores user sessions. Only API may call it, and only after `require_admin`. **Domain control token** proves the caller is our API process, not another container on the network."

> **Dev:** "Does the token authorize start/stop?"
> **Domain expert:** "It authorizes the *service call* only. Admin authorization already happened at the API route. Token + admin check = two layers."

> **Dev:** "Can we reuse CONFIG_ENCRYPTION_KEY?"
> **Domain expert:** "No. Fernet key encrypts provider credentials at rest. **Domain control token** is a separate deployment secret for internal service-to-service auth."

## Canonical references

- [`ce-p3-knowledge-domains-runtime-lifecycle.md`](../ce-p3-knowledge-domains-runtime-lifecycle.md) — §3.4, §8.1, §14
- [`p32-architecture-diagrams.md`](../p3/p32-architecture-diagrams.md) — network topology, controller contract

## Flagged ambiguities

- **Domain control token** authenticates API→controller only; it does not prove which admin user triggered the action — that lives in `operation_records.actor_user_id` after API auth.
- Token rotation requires coordinated redeploy/restart of API and controller with matching new value; no hot dual-token window in Phase 3.
- Internal network isolation is necessary but not sufficient; token blocks arbitrary containers from invoking Docker lifecycle if network is misconfigured.
