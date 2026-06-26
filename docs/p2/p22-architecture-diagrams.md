# Phase 2 Architecture Diagrams — Junior Dev Guide

ASCII maps for how Phase 2 fits together. Canonical detail: [`ce-p2-admin-configs-runtime-settings.md`](../ce-p2-admin-configs-runtime-settings.md). Rule cheat sheet: [`p21-core-rules.md`](p21-core-rules.md).

---

## 1. Big picture — what you build

```
  curl / httpx tests / admin API client
              |
              v
      +-------------------+
      |  Context Engine   |
      |  API (FastAPI)    |
      |  Phase 1 auth +   |
      |  admin config     |
      +-------------------+
              |
              v
      +-------------------+
      |    PostgreSQL     |
      |  users + sessions |
      |  provider_configs |
      |  model_profiles   |
      |  runtime_settings |
      +-------------------+
              |
              v
      +-------------------+
      | TrustedRuntime    |
      | Resolver (private)|
      | decrypt + resolve |
      +-------------------+
              |
              v
      future phases only
      (domains, parse, chat)
```

**Explain:** No React. No browser. Admin configures trusted runtime via HTTP. Server encrypts credentials before DB write. Member cannot read or change config. Resolver is private — future runtime code gets config only through it.

**Phase 2 proof chain:**

```
admin login
    -> PUT OpenAI credential
    -> DB stores ciphertext (not raw key)
    -> POST synthesis model profile
    -> PATCH active synthesis profile
    -> PATCH docling parser
    -> TrustedRuntimeResolver resolves private config
    -> GET response: isConfigured=true, no secret/ciphertext
member login
    -> every /admin/runtime-settings/* = 403
anonymous
    -> every /admin/runtime-settings/* = 401
```

---

## 2. Docker startup — same shape as Phase 1 + encryption key

```
  docker compose up --build
           |
           v
  +------------------+
  |    postgres      |  users + sessions + trusted config
  |  (no host port)  |  volume: postgres_data
  +--------+---------+
           | healthy
           v
  +------------------+
  |     migrate      |  alembic upgrade head
  |  (runs once,     |  0001 Phase 1 + 0002 trusted config
  |   then exits)    |
  +--------+---------+
           | success
           v
  +------------------+
  |       api        |  FastAPI on :8010
  |  lifespan:       |
  |  validate        |
  |  CONFIG_         |
  |  ENCRYPTION_KEY  |
  |  seed admin      |
  +------------------+
           |
           v
  /health/live  -> 200 (no DB)
  /health/ready -> 200 (DB ok)
```

**Explain:** Three containers only — same as Phase 1. New: API refuses start if `CONFIG_ENCRYPTION_KEY` missing or invalid Fernet key. Migration `0002` adds three config tables. No Redis, workers, provider services, secret volumes.

**New `.env` (Phase 2):**

```
CONFIG_ENCRYPTION_KEY=<generated Fernet key>
OLLAMA_BASE_URL=http://ollama:11434/v1   (optional until Ollama used)
```

**NOT in `.env`:** `OPENAI_API_KEY`, `REDUCTO_API_KEY`, provider URLs, model lists.

---

## 3. Code layers — who owns what

```
  HTTP request (admin only)
       |
       v
  +------------------+     +---------------------------+
  | api/v1/          | --> | TrustedRuntimeConfig      |
  | admin_runtime_   |     | Service                   |
  | config.py        |     | encrypt, validate, mutate |
  +------------------+     +---------------------------+
       ^                              |
       |                              v
  require_admin              +---------------------------+
  (Phase 1 auth)             | repositories/             |
                             | trusted_runtime_config    |
                             | SQL only                  |
                             +---------------------------+
                                          |
                                          v
                             +---------------------------+
                             | db/models/                |
                             | trusted_runtime_config    |
                             +---------------------------+

  future runtime caller (NOT HTTP)
       |
       v
  +---------------------------+
  | TrustedRuntimeResolver    |
  | decrypt + resolve only    |
  +---------------------------+
       |
       v
  private ResolvedModelProfile / ResolvedParser
  (never API response, never log, never cache)
```

**Explain:** Route = HTTP in/out only. ConfigService = admin mutations + Fernet encrypt. Repo = DB queries. Resolver = private read + decrypt for future phases. Route must NOT decrypt, write SQL, or call providers.

**Bad:**

```
route -> decrypt credential -> return in JSON     (NO)
route -> SQL + encrypt in one fn                (NO)
member GET /admin/runtime-settings              (NO)
store API key plaintext in DB                   (NO)
model profile stores base_url or secret name    (NO)
LightRAG reads provider_configs directly        (NO)
```

**Good:**

```
route -> TrustedRuntimeConfigService -> encrypt -> repository -> DB
future caller -> TrustedRuntimeResolver -> private resolved config
```

---

## 4. DB model — three new tables (+ Phase 1 unchanged)

```
  +---------------------------+
  |     provider_configs      |   exactly 4 rows (seeded)
  +---------------------------+
  | kind (PK): openai|bedrock |   one row per known provider
  |           ollama|reducto  |
  | region (Bedrock only)     |
  | secret_ciphertext (Fernet) |  null for ollama
  | created_at, updated_at    |
  | created_by, updated_by      |
  +---------------------------+
           ^
           | FK provider_kind
           |
  +---------------------------+
  |      model_profiles       |
  +---------------------------+
  | id (PK, UUID)             |
  | display_name (UNIQUE)     |
  | purpose: synthesis|embed  |
  | provider_kind (no reducto)|
  | model_id (opaque string)  |
  | vector_dimensions         |  embedding only; null for synthesis
  | created_at, updated_at    |
  | created_by, updated_by    |
  +---------------------------+
           ^
           | FK active_synthesis_profile_id
           |
  +---------------------------+
  |     runtime_settings      |   exactly 1 row (singleton)
  +---------------------------+
  | singleton = true (PK)     |
  | active_synthesis_profile  |  null = none active
  | active_parser_kind        |  docling | reducto
  | updated_at, updated_by    |
  +---------------------------+

  NEVER in DB: raw credential plaintext
  NEVER in API: secret_ciphertext, raw credential
  NEVER on profile: base_url, secret env name, extra JSON
```

**Explain:** Provider config = credential + Bedrock region. Model profile = admin allowlist of usable models. Runtime settings = one active synthesis + one parser. Four provider rows exist from migration — admin updates them, never creates/deletes providers.

**Provider row rules:**

```
openai:   region=null, secret required before active synthesis uses it
bedrock:  region required (lowercase AWS), secret required
ollama:   region=null, secret=null, endpoint from OLLAMA_BASE_URL in .env
reducto:  region=null, secret required before reducto parser selection
```

---

## 5. Credential encrypt flow — admin saves provider key

```
  Admin                          API                         PostgreSQL
    |                               |                               |
    | PUT .../providers/openai      |                               |
    | { "secret": "sk-..." }        |                               |
    |------------------------------>|                               |
    |                               | require_admin                 |
    |                               | SecretCipher.encrypt(secret)  |
    |                               | UPDATE provider_configs       |
    |                               |   secret_ciphertext = Fernet  |
    |                               |------------------------------>|
    |                               |                               |
    | 200 { kind, isConfigured,     |                               |
    |      updatedAt }              |  NO secret in response        |
    |<------------------------------|                               |

  DB stores: gAAAAAB... (ciphertext)
  DB never stores: sk-...
```

**Explain:** Raw credential exists only in inbound request and short-lived server memory during encrypt. Response shows `isConfigured: true` — not the key. Rotation = PUT same provider again with new secret; old ciphertext replaced, no history row.

**Rotation:**

```
PUT provider with new secret
    -> validate shape
    -> encrypt replacement
    -> UPDATE same row
    -> old ciphertext gone
    -> model profile IDs unchanged
```

---

## 6. Every Phase 2 request — admin gate on top of Phase 1 session

```
  Request arrives with Cookie: ce_session=<raw>
              |
              v
       Phase 1 session check (unchanged)
              |
      +-------+-------+
      | invalid?      |
      +-------+-------+
              |
         401 unauthenticated

              |
         valid session
              v
         CurrentUser loaded
              |
              v
       require_admin (Phase 2 routes)
              |
      +-------+-------+
      | role=member   |
      +-------+-------+
              |
         403 forbidden

              |
         role=admin
              v
         handler runs
```

**Route access matrix (Phase 2 additions):**

```
Route                                    | anon | member | admin
-----------------------------------------|------|--------|------
GET  /api/v1/admin/runtime-settings      | 401  |  403   | 200
PUT  .../providers/{kind}                | 401  |  403   | 200
POST .../model-profiles                  | 401  |  403   | 200
PATCH .../model-profiles/{id}          | 401  |  403   | 200
DELETE .../model-profiles/{id}           | 401  |  403   | 204/409
PATCH /api/v1/admin/runtime-settings     | 401  |  403   | 200
```

**Explain:** Phase 1 auth unchanged. Phase 2 adds admin-only config routes. 401 = not logged in. 403 = logged in but member. User/chat routes never choose provider/model/parser — deferred to later phases.

---

## 7. Model profile flow — admin allowlist

```
  Admin creates synthesis profile
           |
           v
  POST /model-profiles
  { displayName, purpose: synthesis,
    providerKind: openai|bedrock|ollama,
    modelId: "gpt-4.1" }
           |
           v
  profile stored (provider may be unconfigured yet)
           |
           v
  Admin activates synthesis
           |
           v
  PATCH /runtime-settings
  { activeSynthesisProfileId: uuid }
           |
           v
  service validates:
    profile purpose = synthesis
    provider config ready (credential + region if bedrock)
           |
           v
  runtime_settings updated

  Admin creates embedding profile
           |
           v
  POST /model-profiles
  { purpose: embedding,
    modelId: "text-embedding-3-small",
    vectorDimensions: 1536 }   <-- required
           |
           v
  stored as catalog only (no global active embedding)
           |
           v
  Phase 3 picks one per domain
```

**Explain:** `model_id` = exact opaque provider string admin types manually. No hardcoded catalog. No discovery API in Phase 2. Reducto cannot have model profile. Embedding profiles need `vectorDimensions`. Only one global active synthesis profile at a time.

**Immutable after create:**

```
purpose       -> cannot change
providerKind  -> cannot change
```

**Delete guard:**

```
active synthesis profile -> DELETE = 409 conflict
unreferenced profile     -> DELETE = 204
```

---

## 8. Parser selection — docling vs reducto

```
  runtime_settings.active_parser_kind
           |
     +-----+-----+
     |           |
  docling     reducto
     |           |
     v           v
  no cred     Reducto credential
  required    must exist in
              provider_configs
     |           |
     v           v
  always       PATCH fails 422
  valid        if no credential
  locally
```

**Explain:** Docling = default parser, no credential. Reducto = requires configured Reducto provider row first. Parser choice is global singleton — not per-document, not per-user.

**Activation flow:**

```
PATCH { activeParserKind: "docling" }     -> always ok
PATCH { activeParserKind: "reducto" }     -> 422 if Reducto unconfigured
PUT Reducto credential
PATCH { activeParserKind: "reducto" }     -> ok
```

---

## 9. TrustedRuntimeResolver — private boundary

```
  Future caller (Phase 3/4/5/7 — NOT HTTP route)
              |
              v
  +---------------------------+
  | TrustedRuntimeResolver    |
  +---------------------------+
              |
    +---------+---------+---------+
    |         |         |         |
    v         v         v         v
 resolve   resolve   resolve   read
 active    embedding active    OLLAMA_
 synthesis profile   parser    BASE_URL
 profile   by id     kind      from .env
    |         |         |
    v         v         v
 SecretCipher.decrypt (only when provider needs credential)
    |         |         |
    v         v         v
 ResolvedModelProfile / ResolvedParser
 (private — never serialize, log, cache, or return to client)
```

**Resolver methods:**

```
resolve_active_synthesis()              -> ResolvedModelProfile
resolve_embedding_profile(profile_id)   -> ResolvedModelProfile
resolve_active_parser()                 -> ResolvedParser
```

**ResolvedModelProfile (private):**

```
profileId, purpose, providerKind, modelId,
vectorDimensions, providerSecret, region, ollamaBaseUrl
```

**ResolvedParser (private):**

```
kind: docling | reducto
providerSecret: null (docling) | decrypted key (reducto)
```

**Explain:** Only resolver decrypts. No endpoint field in result — future provider adapter builds URL from code policy + region. Every resolve reads current DB — no cache. Missing config raises `ConfigurationUnavailable` or `ConfigurationInvalid` internally.

---

## 10. Endpoint ownership — no arbitrary URLs in DB

```
  Provider     URL source              Stored in DB    Stored in .env
  --------     ----------              ------------    --------------
  OpenAI       code-owned official     nothing         nothing
  Bedrock      adapter from region     region only     nothing
  Ollama       deployment infra        nothing         OLLAMA_BASE_URL
  Reducto      code-owned service      nothing         nothing

  model_profiles: NO base_url field
  provider_configs: NO url field
```

**Explain:** Arbitrary DB URL = typo, drift, SSRF risk. Known provider enum + code endpoint policy = one trusted path. Admin stores credential + Bedrock region + exact model_id — not URLs.

**Why no model discovery in Phase 2:**

```
discovery -> provider HTTP client -> network dependency
Phase 2   -> manual model_id -> explicit allowlist -> no network
```

---

## 11. Closed provider enum — four fixed rows

```
  Allowed provider kinds (code enum):
  +--------+----------------------------------+
  | openai | API key in DB ciphertext         |
  | bedrock| region + API key in ciphertext   |
  | ollama | no secret; URL from .env         |
  | reducto| API key in DB ciphertext         |
  +--------+----------------------------------+

  NOT allowed:
  - admin creates new provider kind
  - caller supplies secret name (e.g. provider-secrets/{name})
  - arbitrary base_url on profile or provider row
  - generic plugin registry
  - generic JSON settings blob
```

**Explain:** Migration seeds four rows. Admin updates credentials — never adds/deletes provider kinds. Legacy v1 allowed secret-name targeting and arbitrary URLs — Phase 2 rejects that pattern.

---

## 12. v1 legacy vs Phase 2 — what changed

```
  Legacy v1                         Phase 2
  ---------                         -------
  model profile stores base_url     split provider config from profile
  secret env-var name on profile    known provider row only
  credential from DB or .env        encrypted DB only (+ encryption root in .env)
  synthesis candidates/revisions  one active synthesis, rotate in place
  separate AI + parser settings     one runtime_settings singleton
  test-connection /models call      save = local validation only, no network
  global default embedding          no global embedding; Phase 3 per domain
  browser config sync workflow      resolver reads DB; no sync action
```

**Explain:** Legacy code in `.references/code/` is reference only. Do not copy its DB shape or API routes.

---

## 13. Admin API surface — one prefix

```
  /api/v1/admin/runtime-settings
       |
       +-- GET     full safe config snapshot
       |
       +-- PATCH   active synthesis + parser
       |
       +-- PUT .../providers/{kind}
       |           openai | bedrock | ollama | reducto
       |
       +-- POST    .../model-profiles
       +-- PATCH   .../model-profiles/{id}
       +-- DELETE  .../model-profiles/{id}
```

**Safe GET response includes:**

```
providers[]     -> kind, isConfigured, region, updatedAt (NO secret)
modelProfiles[] -> id, displayName, purpose, modelId, vectorDimensions
activeSynthesisProfileId
activeParserKind
```

**Safe GET response NEVER includes:**

```
secret, apiKey, secretCiphertext, configEncryptionKey, baseUrl
```

---

## 14. Error shape — Phase 1 + two new codes

```
  something fails
        |
        v
  Phase 1 typed AppError (unchanged)
        |
        v
  HTTP status + JSON:

  {
    "error": {
      "code": "...",
      "message": "safe text only",
      "requestId": "uuid"
    }
  }

  Phase 2 additions:
  configuration_invalid      -> bad provider/profile/parser relationship
  configuration_unavailable  -> resolver cannot resolve (internal)

  NEVER return: raw credential, ciphertext, provider endpoint, DB error, stack trace
```

**Status map (Phase 2 additions):**

```
404 -> not_found           (unknown provider kind or profile id)
409 -> conflict            (delete active synthesis profile)
422 -> configuration_invalid (e.g. reducto parser without credential)
422 -> validation_failed   (bad JSON, empty secret, wrong fields for provider)
```

---

## 15. Build order — don't skip steps

```
  Step 1: config root + DB schema
  (cryptography, CONFIG_ENCRYPTION_KEY, provider policy,
   0002 migration, seed 4 providers + singleton runtime row)
      |
      v
  Step 2: secret boundary + provider config
  (SecretCipher, provider PUT, encrypt before write, safe DTOs)
      |
      v
  Step 3: model profiles + active synthesis
  (CRUD profiles, PATCH runtime settings, delete guard, readiness checks)
      |
      v
  Step 4: parser + private resolver
  (docling/reducto validation, TrustedRuntimeResolver, private types)
      |
      v
  Step 5: contract + tests
  (OpenAPI snapshot, pytest green, no provider network calls)
```

**Explain:** Each step has checks in foundation doc §13. Jump ahead = rework. Phase 1 test gate must stay green throughout.

---

## 16. Phase boundary — in vs out

```
  PHASE 2 (build now)              NOT PHASE 2 (defer)
  -------------------              --------------------
  admin runtime config API         Next.js / React / browser client
  Fernet credential encrypt        provider SDKs (OpenAI, boto3, etc.)
  4 known provider rows            provider HTTP calls / test-connection
  model profile allowlist          model discovery / catalog sync
  active synthesis + parser        domains / documents / parsing execution
  TrustedRuntimeResolver           LightRAG / chat / SSE
  require_admin on all routes      global active embedding profile
  pytest + OpenAPI snapshot        workers / Redis / queues
  OLLAMA_BASE_URL in .env          domain.env / runtime secret files
                                   credential history / revision workflow
                                   arbitrary base_url / secret names
                                   generic settings JSON table
```

**Explain:** Phase 2 = trusted config boundary. Persist only what later phases must resolve. No provider network path exists yet — do not fake connectivity.

---

## 17. Future phases — how they consume Phase 2

```
  Phase 3 (domains)
       |
       v
  admin picks embedding profile at domain create
  -> resolve_embedding_profile(profile_id)
  -> domain stores profile id (locked after first index in Phase 5)

  Phase 4 (documents)
       |
       v
  snapshot active parser kind
  -> resolve_active_parser()
  -> Docling or Reducto adapter runs

  Phase 5 (LightRAG indexing)
       |
       v
  resolve domain embedding profile
  -> provider adapter builds endpoint from policy

  Phase 7 (chat)
       |
       v
  resolve_active_synthesis() once per turn
  -> freeze resolved config for turn + retry
```

**Explain:** Phase 2 builds the resolver and tables. Later phases call resolver — never read `provider_configs` or decrypt in routes.

---

## 18. SecretCipher — tiny encrypt boundary

```
  .env
  CONFIG_ENCRYPTION_KEY (Fernet root)
           |
           v
  +------------------+
  |  SecretCipher    |
  |  encrypt(raw)    | --> ciphertext string
  |  decrypt(cipher) | --> raw (resolver only)
  +------------------+
           |
           v
  cryptography.fernet.Fernet only
  no custom AES, no cache, no repr of decrypted value
```

**Explain:** One deployment-held root key. Restart must decrypt existing ciphertext — key cannot be derived from password or DB URL. Key rotation deferred. Tests use fixed fixture key only.

---

## Junior cheat sheet

| If you think... | Actually... |
|-----------------|-------------|
| "Store API key in `.env`" | Encrypted DB row; `.env` only has `CONFIG_ENCRYPTION_KEY` |
| "Return key after save so admin can verify" | `isConfigured: true` only |
| "Let admin set OpenAI base URL" | Code-owned endpoint; no URL in DB |
| "Add test-connection route" | No provider calls in Phase 2 |
| "Decrypt in route for GET" | Resolver only; GET returns safe summary |
| "Member can read config" | Every Phase 2 route = `require_admin` |
| "Global active embedding profile" | Catalog only; Phase 3 picks per domain |
| "Reducto synthesis model profile" | Reducto = parser credential only |
| "Model list in `.env`" | Admin types exact `model_id` into profile |
| "Copy v1 ai_settings tables" | New schema: provider_configs + model_profiles + runtime_settings |

---

## Mental model (one line)

**Admin configures trusted runtime through encrypted DB. Member never sees it. Resolver decrypts privately for future runtime. No provider HTTP in Phase 2. No URLs in DB. One active synthesis. Parser is docling or reducto. Models are admin-typed allowlist.**

---

## Related docs

| Doc | Purpose |
|---|---|
| [`p21-core-rules.md`](p21-core-rules.md) | Rule cheat sheet |
| [`ce-p2-admin-configs-runtime-settings.md`](../ce-p2-admin-configs-runtime-settings.md) | Full Phase 2 spec, API contract, tests |
| [`p12-architecture-diagrams.md`](../p1/p12-architecture-diagrams.md) | Phase 1 diagrams (auth foundation) |
