# Phase 2 — Legacy vs Greenfield Architecture Review

Compares the legacy reference codebase (`.references/code/app`, v1 snapshot) against the greenfield Phase 2 plan ([`ce-p2-admin-configs-runtime-settings.md`](../ce-p2-admin-configs-runtime-settings.md)).

**Review date:** 2026-06-26  
**Method:** Static source and plan review (no runtime execution)  
**Legacy basis:** Production-readiness review in [`.references/review/context-engine-review.md`](../../.references/review/context-engine-review.md)  
**Review template:** [`.prompts/legacy-greenfield-rebuild-architecture-review.md`](../../.prompts/legacy-greenfield-rebuild-architecture-review.md)

At review time, no greenfield implementation existed (`backend/` absent). This document evaluates whether the Phase 2 plan is a cleaner, lower-entropy trusted-config boundary that fixes legacy configuration entropy without losing essential admin capabilities.

---

## 1. Executive Assessment

### Is the greenfield rebuild materially better (for Phase 2 scope)?

**Yes.** The Phase 2 plan collapses two legacy admin subsystems (`/admin/ai-settings`, `/admin/document-parser-settings`) into one typed boundary with three tables, one resolver, and one API prefix. It directly addresses legacy findings RAG-002 (client-controlled model/profile resolution) and RAG-007 (plaintext secrets copied to `domain.env`) by forbidding runtime file generation and centralizing decryption in `TrustedRuntimeResolver`.

### Does it preserve the core product correctly?

**Yes, for Phase 2 intent.** Admin-only trusted configuration — provider credentials, model allowlist, active synthesis selection, parser selection — is preserved in substance. Several legacy admin conveniences (connectivity test routes, auto-seeded profiles, synthesis candidate workflow, global default embedding, parser JSON tuning) are deliberately removed or deferred because they added entropy without improving the trusted-config contract.

### Highest-risk gaps before Phase 2 replaces legacy settings

| Risk | Why |
|------|-----|
| No credential connectivity test | Legacy admins validate keys via `/provider-secrets/{name}/test` and profile test routes. Phase 2 defers all provider HTTP. Misconfigured keys surface only when Phase 5/7 runtime adapters run. |
| Parser tuning config deferred | Legacy `document_parser_profiles.config` holds Docling/Reducto options (chunking, images, filters). Phase 2 stores only `activeParserKind` enum. Phase 4 must define where parser adapter options live. |
| Provider kind rename `bedrock_openai` → `bedrock` | Legacy `ProviderKind.BEDROCK_OPENAI`. Greenfield `bedrock` with Region on `provider_configs`. Migration and client port must map. |
| Global default embedding removed | Legacy requires both `default_llm_profile_id` and `default_embedding_profile_id`. Greenfield has no global embedding default; Phase 3 selects per domain. Admin workflow changes. |
| Profile ID shape change | Legacy slug IDs (`openai-gpt-4o-mini`). Greenfield UUIDs. Clean DB is fine; legacy import needs mapping. |
| Secret name → provider kind binding | Legacy profiles reference `api_key_env_var` (caller-chosen secret name). Greenfield binds credential to known provider row. Legacy data cannot migrate without restructuring. |
| Phase 1 prerequisite | Phase 2 depends on implemented opaque sessions and `/api/v1/*` versioning. Neither exists in repo yet. |

### Verdict

Phase 2 plan is the right simplification of legacy configuration. It is not cutover-ready against legacy today because nothing is built yet, and several contract differences must be tracked for browser port (Phase 8+) and optional legacy DB import.

---

## 2. Product and Functional Parity Matrix

| Area / Workflow | Legacy Behavior | Greenfield (Phase 2 Plan) | Assessment | Required Action |
|---|---|---|---|---|
| Admin route surface | `/admin/ai-settings/*`, `/admin/document-parser-settings/*` (unversioned) | Single `/api/v1/admin/runtime-settings/*` | Intentional improvement | Document route map for future browser admin UI |
| Admin auth gate | `require_admin` on all settings routes | Same + Phase 1 session contract | Neutral | Depends on Phase 1 |
| Provider credential storage | Encrypted DB + optional `os.getenv()` fallback | Encrypted DB only; `CONFIG_ENCRYPTION_KEY` required at startup | Intentional improvement | Remove env fallback pattern entirely |
| Secret identifier | Caller supplies `secret_name` on `PUT /provider-secrets/{secret_name}` | Known provider enum only (`openai`, `bedrock`, `ollama`, `reducto`) | Intentional improvement | Do not reintroduce user-controlled secret names |
| Secret versioning | `ai_provider_secret_versions` table; synthesis pins `credential_version_id` | Rotate in place; no history rows | Intentional improvement | Phase 7 freezes resolved config per turn instead |
| Provider connectivity test | `POST .../provider-secrets/{name}/test` probes `/models` via httpx | No provider HTTP in Phase 2 | Legacy debt intentionally not carried forward (for now) | Add test endpoint in later phase when runtime adapter exists |
| Model profile test | `POST .../profiles/{id}/test` validates secret presence / local shape | No test route | Legacy debt intentionally not carried forward (for now) | Same as above |
| Model profile fields | `base_url`, `api_key_env_var`, `binding`, `token_limit`, `send_dimensions`, `use_base64`, `extra` JSON, `is_enabled` | `displayName`, `purpose`, `providerKind`, `modelId`, `vectorDimensions` only | Intentional improvement | Fixes SSRF/drift from arbitrary URLs and config blobs |
| Model profile IDs | Admin-chosen slug (`openai-gpt-4o-mini`) | Server-generated UUID | Intentional improvement | Cleaner FK references |
| Profile create | Admin supplies all transport fields including URL | Admin supplies opaque `modelId` only; endpoint owned by code | Intentional improvement | Bedrock Region on provider config, not profile |
| Global default LLM | `default_llm_profile_id` in `ai_model_settings` | Replaced by `activeSynthesisProfileId` on singleton `runtime_settings` | Intentional improvement | One active synthesis, not a separate default |
| Global default embedding | Required `default_embedding_profile_id` | **None** — Phase 3 selects per domain | Product/design drift (intentional) | Document in Phase 3 handoff |
| Synthesis activation | Candidate → validate → activate workflow with revisions | Direct `activeSynthesisProfileId` assignment | Intentional improvement | Phase 7 freeze replaces revision pinning |
| Synthesis profile table | Separate `ai_synthesis_profiles` with revision/supersedes/validation | No synthesis table; synthesis = `model_profiles` where `purpose=synthesis` | Intentional improvement | Less state, same runtime outcome |
| Auto-seed profiles | `ensure_seeded()` creates 4 default profiles + defaults on first access | Migration seeds provider rows + empty runtime only; no model profiles | Intentional improvement | Safer default = no active synthesis until admin configures |
| Parser selection | Active `document_parser_profile_id` referencing profile table | `activeParserKind` enum (`docling` \| `reducto`) | Intentional improvement | No parser profile table |
| Parser profile config | JSON blob per profile (Docling images, Reducto chunking/filters) | Not stored in Phase 2 | Incomplete migration (acceptable) | Phase 4 defines parser adapter defaults or config surface |
| Parser test | `POST .../profiles/{id}/test` calls Reducto connectivity | No parser test route | Legacy debt intentionally not carried forward (for now) | Defer to Phase 4 |
| Reducto base URL | Stored on parser profile (`https://platform.reducto.ai`) | Code-owned endpoint | Intentional improvement | Matches OpenAI/Bedrock URL policy |
| Provider enum | `openai`, `bedrock_openai`, `ollama` | `openai`, `bedrock`, `ollama`, `reducto` (Reducto as provider, not parser-only secret) | Intentional improvement | Unified credential model for parser + future use |
| Bedrock config | `base_url` on profile + bearer token secret | `region` on provider config + encrypted secret | Intentional improvement | Adapter derives endpoint in Phase 5/7 |
| Ollama config | `base_url` on profile; no secret | No profile URL; `OLLAMA_BASE_URL` in `.env` only | Intentional improvement | Deployment-owned endpoint |
| Encryption key | `ai_secret_encryption_key` or fallback to `secret_key` (SHA-256 derived) | Dedicated `CONFIG_ENCRYPTION_KEY`; startup fails if missing/invalid | Intentional improvement | No key derivation fallback |
| Safe API response | Returns `secret_status` map keyed by env var names; exposes `api_key_env_var`, `base_url` | Returns `isConfigured` per provider; never env var names or URLs | Intentional improvement | Future browser admin uses safe summaries |
| Secret clear | `DELETE /provider-secrets/{secret_name}` | No clear endpoint; rotate via PUT replacement | Product/design drift (minor) | Document: deactivate by changing references first |
| Runtime secret delivery | `write_domain_env()` copies decrypted secrets to persistent `domain.env` | No runtime files in Phase 2; resolver decrypts at private call site | Intentional improvement | Fixes RAG-007 at source |
| Runtime sync UI | Browser "Apply config to stale domains" workflow | Not in Phase 2 (no domains) | Legacy debt intentionally not carried forward | Later phases read resolver on demand; no manual sync |
| Config resolution | `AIModelSettingsService`, `ModelProfileResolver`, `ActiveSynthesisProfileResolver` scatter reads/decrypt | Single `TrustedRuntimeResolver` | Intentional improvement | One decryption boundary |
| Member config access | 403 via `require_admin` (same) | 403 via `require_admin` (same) | Neutral | Integration tests must prove |
| Client model override | `ModelProfileResolver.resolve_llm_profile(llm_profile_id)` accepts caller ID; legacy chat route uses it | No caller-supplied profile IDs on any Phase 2 route | Intentional improvement | Aligns with RAG-002 removal |
| Error shape | FastAPI `detail` string | Typed `{ error: { code, message, requestId } }` + `configuration_invalid` / `configuration_unavailable` | Intentional improvement | Extend Phase 1 error contract |

---

## 3. Architecture Comparison

| Layer | Legacy Design | Greenfield Design | Better / Worse / Neutral | Reasoning |
|---|---|---|---|---|
| Frontend | Next.js admin panels for AI settings, parser settings, runtime sync | No browser in Phase 2 | Better | API-first defers UI coupling |
| API surface | Two route modules, 15+ endpoints, unversioned | One route module under `/api/v1/admin/runtime-settings` | Better | Single contract, fewer moving parts |
| Config services | `AIModelSettingsService` + `DocumentParserSettingsService` (parallel) | `TrustedRuntimeConfigService` (mutations) + `TrustedRuntimeResolver` (reads/decrypt) | Better | Explicit read/write split |
| Provider policy | Implicit in profile rows and env var names | `ProviderPolicy` pure code module | Better | Endpoint ownership in one place |
| Database | 7 tables: profiles, settings, synthesis profiles, secrets, secret versions, parser profiles, parser settings | 3 tables: `provider_configs`, `model_profiles`, `runtime_settings` | Better | Fewer joins, clearer ownership |
| Secret storage | `ai_provider_secrets` keyed by caller secret name + version history | `provider_configs.secret_ciphertext` keyed by provider kind | Better | No arbitrary secret identifiers |
| Secret fallback | DB then `os.getenv(secret_name)` | DB only | Better | Eliminates split-brain credential source |
| Encryption | `SecretCryptoService`; key from settings with SHA-256 fallback | `SecretCipher`; strict Fernet key; no fallback | Better | Predictable decrypt after restart |
| Model allowlist | Profiles with transport metadata and enable flags | Profiles with purpose/provider/modelId/dimensions only | Better | Allowlist without transport leakage |
| Synthesis state | Revision graph with validation status | Single active profile pointer | Better | Same effective behavior, less ceremony |
| Embedding selection | Global default required at all times | Per-domain in Phase 3; catalog only in Phase 2 | Better | Matches domain-lock semantics in RAG review |
| Parser config | Profile table + JSON config blob | Enum on runtime singleton | Better for Phase 2 | Parser execution details deferred to Phase 4 |
| Resolution boundary | Multiple services/repos decrypt or read env | `TrustedRuntimeResolver` only decrypts | Better | Fixes scattered secret access |
| Runtime files | `domain.env` written with plaintext secrets on domain lifecycle | None | Better | Directly addresses RAG-007 |
| Provider HTTP | httpx probe on save/test | Forbidden in Phase 2 | Better | No duplicate runtime before runtime exists |
| Workers / Redis | Not in settings path (but domain deploy uses them) | None | Neutral | Correct YAGNI for Phase 2 |
| Compose stack | Same multi-service stack as v1 | Phase 1 shape unchanged (postgres + migrate + api) | Better | No new infrastructure for config |
| Seeding | Auto-seed profiles + defaults on first GET | Seed provider rows + empty runtime row only | Better | No false "ready" state |

---

## 4. Findings by Priority

### P2-001 — Legacy credentials fall back to process environment

| Field | Value |
|---|---|
| Priority | High |
| Classification | Architecture regression (in legacy) |
| Evidence | Legacy `AIModelSettingsService.get_provider_secret_value()` and `DocumentParserSettingsService.get_provider_secret_value()` read encrypted DB then `os.getenv(normalized)` |
| Why it matters | Deploy-time env and DB config can diverge; ops cannot tell which source is active; rotation in UI may not affect runtime |
| Recommendation | Phase 2 DB-only rule is correct. Never reintroduce env fallback for provider credentials |
| Fix before cutover | Yes — greenfield implementation must not copy fallback |

### P2-002 — Plaintext provider secrets copied to persistent `domain.env`

| Field | Value |
|---|---|
| Priority | Blocker (for production; addressed by greenfield direction) |
| Classification | Architecture regression (in legacy) |
| Evidence | Legacy `LightRAGDomainService._write_domain_env()` via `write_domain_env()`; RAG-007 in context-engine-review |
| Why it matters | Secrets persist in volume backups, support bundles, and shared mounts |
| Recommendation | Phase 2 forbids runtime files. Phase 5+ must inject secrets at private call time only |
| Fix before cutover | Yes — before any domain runtime ships |

### P2-003 — Caller-controlled secret names on profiles and API

| Field | Value |
|---|---|
| Priority | High |
| Classification | Architecture regression (in legacy) |
| Evidence | Legacy `PUT /admin/ai-settings/provider-secrets/{secret_name}`; profiles store `api_key_env_var` |
| Why it matters | Admin can create arbitrary secret targets; profiles decouple from provider identity |
| Recommendation | Phase 2 known-provider enum is correct |
| Fix before cutover | Yes |

### P2-004 — Arbitrary `base_url` on model and parser profiles

| Field | Value |
|---|---|
| Priority | High |
| Classification | Architecture regression (in legacy) |
| Evidence | Legacy `CreateAIModelProfileRequest.base_url` required; parser profiles store Reducto URL |
| Why it matters | SSRF surface, typo drift, ambiguous provider behavior |
| Recommendation | Phase 2 code-owned endpoints + Bedrock Region only |
| Fix before cutover | Yes |

### P2-005 — Synthesis candidate/revision workflow adds state without safety gain

| Field | Value |
|---|---|
| Priority | Medium |
| Classification | Unnecessary complexity (legacy) |
| Evidence | Legacy `ai_synthesis_profiles` with `revision_number`, `supersedes_profile_id`, `credential_version_id`, validate/activate routes |
| Why it matters | Extra tables and admin steps; credential versioning overlaps with secret rotation |
| Recommendation | Phase 2 direct active profile + Phase 7 per-turn freeze is simpler |
| Fix before cutover | N/A — do not port workflow |

### P2-006 — Global default embedding profile conflicts with per-domain lock

| Field | Value |
|---|---|
| Priority | Medium |
| Classification | Product/design drift (intentional) |
| Evidence | Legacy `ai_model_settings.default_embedding_profile_id` required; greenfield defers to Phase 3 domain selection + Phase 5 lock |
| Why it matters | Legacy global default implies all domains share embedding; greenfield makes domain ownership explicit |
| Recommendation | Keep greenfield model. Document admin workflow change |
| Fix before cutover | Before domain phase browser UI |

### P2-007 — No provider connectivity test in Phase 2

| Field | Value |
|---|---|
| Priority | Medium |
| Classification | Functional regression (acceptable deferral) |
| Evidence | Legacy `test_provider_secret`, `test_profile`, `test_document_parser_profile` routes; Phase 2 §11 explicitly forbids provider HTTP |
| Why it matters | Admins lose immediate "is this key valid?" feedback |
| Recommendation | Accept for Phase 2. Add server-only test endpoint when Phase 5/7 adapter exists — reuse same adapter, not duplicate httpx probe |
| Fix before cutover | Before replacing legacy admin settings UI |

### P2-008 — Parser adapter tuning config not carried into Phase 2

| Field | Value |
|---|---|
| Priority | Medium |
| Classification | Incomplete migration (planned) |
| Evidence | Legacy `DocumentParserProfileRow.config` JSON (Docling image settings, Reducto chunking/filter blocks); Phase 2 stores only `activeParserKind` |
| Why it matters | Phase 4 parser execution needs defaults for image generation, chunk modes, etc. |
| Recommendation | Phase 4 plan must specify: code defaults vs new config surface vs env |
| Fix before cutover | Before document parsing cutover |

### P2-009 — Provider kind rename `bedrock_openai` → `bedrock`

| Field | Value |
|---|---|
| Priority | Medium |
| Classification | Product/design drift |
| Evidence | Legacy `ProviderKind.BEDROCK_OPENAI = "bedrock_openai"`; Phase 2 `bedrock` with Region field |
| Recommendation | Keep `bedrock`. Record in handoff for client/API migration |
| Fix before cutover | Before legacy DB import or browser port |

### P2-010 — Auto-seed model profiles mask "not configured" state

| Field | Value |
|---|---|
| Priority | Low |
| Classification | Intentional improvement |
| Evidence | Legacy `ensure_seeded()` creates four profiles and sets defaults; Phase 2 migration seeds no model profiles |
| Recommendation | Greenfield empty catalog is correct — chat/indexing must fail closed until admin configures |
| Fix before cutover | No |

### P2-011 — Legacy encryption key fallback weakens restart contract

| Field | Value |
|---|---|
| Priority | Medium |
| Classification | Intentional improvement |
| Evidence | Legacy `SecretCryptoService.from_settings()` uses `ai_secret_encryption_key or secret_key` with SHA-256 derivation; Phase 2 requires valid Fernet `CONFIG_ENCRYPTION_KEY` |
| Recommendation | Implement strict startup validation as specified |
| Fix before cutover | Yes |

### P2-012 — Legacy exposes secret env var names in API responses

| Field | Value |
|---|---|
| Priority | Medium |
| Classification | Intentional improvement |
| Evidence | Legacy `AIModelProfileResponse.api_key_env_var`, `secret_status` dict keyed by env var name |
| Why it matters | Leaks internal credential naming to browser; couples UI to env convention |
| Recommendation | Phase 2 `isConfigured` per provider only |
| Fix before cutover | Yes for future browser admin |

### P2-013 — `is_enabled` profile flag replaced by delete guards

| Field | Value |
|---|---|
| Priority | Low |
| Classification | Product/design drift (minor) |
| Evidence | Legacy profiles can be disabled; active synthesis source cannot be disabled; Phase 2 has no enable flag — delete blocked if referenced |
| Recommendation | Simpler lifecycle is fine; document that "disable" = delete or change active pointer |
| Fix before cutover | Before admin UI port |

### P2-014 — Unversioned legacy routes vs `/api/v1`

| Field | Value |
|---|---|
| Priority | Low |
| Classification | Intentional improvement |
| Evidence | Legacy `/admin/ai-settings`; Phase 2 `/api/v1/admin/runtime-settings` |
| Recommendation | All future admin client work uses v1 prefix |
| Fix before cutover | Browser phase |

### P2-015 — Legacy `ModelProfileResolver` allows caller-supplied profile override

| Field | Value |
|---|---|
| Priority | High (cross-phase; config boundary) |
| Classification | Architecture regression (in legacy) |
| Evidence | Legacy `ModelProfileResolver.resolve_llm_profile(llm_profile_id)`; used by deprecated chat route (RAG-002) |
| Why it matters | Authenticated users could bypass global active synthesis |
| Recommendation | Phase 2 resolver has no caller override paths. Phase 7 must resolve active synthesis only |
| Fix before cutover | Yes — already in Phase 2/7 plans |

---

## 5. Unnecessary Complexity to Remove

Do **not** carry these legacy pieces into Phase 2:

| Legacy artifact | Why exclude |
|---|---|
| `ai_provider_secret_versions` table | Rotate in place; Phase 7 freezes per turn |
| `ai_synthesis_profiles` revision graph | Direct active synthesis pointer suffices |
| Synthesis validate/activate/candidate routes | Ceremony without added safety at config-only phase |
| `PUT /defaults` for LLM + embedding globals | Replaced by active synthesis + Phase 3 domain embedding |
| `provider-secrets/{secret_name}` path param | Known provider enum only |
| `api_key_env_var` on profiles | Credential lives on provider config row |
| `base_url`, `binding`, `token_limit`, `send_dimensions`, `use_base64`, `extra` on profiles | Transport belongs in adapter code |
| `is_enabled` on profiles | Use delete guards and active pointer |
| `document_parser_profiles` table + JSON config | Parser kind enum for Phase 2; tuning deferred to Phase 4 |
| `ensure_seeded()` default model profiles | Empty catalog until admin configures |
| httpx `/models` probe and Reducto connectivity test on save | No provider HTTP until runtime phases |
| `os.getenv()` secret fallback | DB-only credentials |
| `secret_status` keyed by env var names | Safe `isConfigured` per provider |
| Runtime sync / stale-domain apply workflow | Resolver reads current config on demand |
| `domain.env` / `write_domain_env()` | Plaintext secret leak (RAG-007) |

Do **not** add in Phase 2:

| Speculative addition | Why exclude |
|---|---|
| Provider SDKs (OpenAI, boto3, Reducto) | No runtime calls yet |
| Model discovery / catalog sync | Manual `modelId` suffices |
| Generic provider plugin registry | Closed enum |
| Generic JSON settings table | Typed singleton + profiles |
| Credential history / audit ledger | Deferred |
| Browser admin UI | Phase 8+ |
| Domain/runtime lifecycle | Phase 3+ |
| KMS/Vault integration | Fernet + deployment key enough for now |

---

## 6. Cutover Readiness

### Safe to replace now (once Phase 2 is implemented)

- Admin-only trusted configuration API (curl/tests/future UI backend)
- Encrypted provider credentials at rest with strict encryption key
- Known provider enum with Region for Bedrock
- Model profile allowlist (synthesis + embedding catalog)
- Active synthesis profile selection
- Active parser kind selection (docling / reducto)
- Private `TrustedRuntimeResolver` for future phases
- Member forbidden from all config routes

### Must be migrated or rebuilt first

| Legacy capability | Greenfield phase |
|---|---|
| Phase 1 auth/session | Phase 1 (prerequisite) |
| Browser admin settings UI | Phase 8+ (or interim curl/scripts) |
| Provider connectivity test buttons | Later phase with runtime adapter |
| Parser tuning UI (Docling/Reducto options) | Phase 4 parser execution plan |
| Global default embedding workflow | Phase 3 domain creation |
| Runtime sync "apply to stale domains" | Removed — on-demand resolver reads |
| Legacy profile/synthesis/secret rows | Clean DB or one-time migration script (non-trivial) |
| `bedrock_openai` provider value | Map to `bedrock` + Region |
| Client paths to `/admin/ai-settings` | Rewrite to `/api/v1/admin/runtime-settings` |

### Legacy behavior to deliberately retire

- User-controlled secret names (`OPENAI_API_KEY` as profile field)
- Secret version rows and synthesis credential pinning
- Synthesis candidate validate/activate workflow
- Global default embedding profile requirement
- Auto-seeded model profiles on first access
- Provider/profile/parser test routes that call external APIs during config save
- `os.getenv()` credential fallback
- `base_url` on model/parser profiles
- `domain.env` plaintext secret files
- Browser runtime-sync apply workflow
- Separate AI settings and parser settings API modules
- Profile `is_enabled` soft-disable (replace with delete + guards)

### Lean ordered remediation plan

```text
Phase 1 implementation (prerequisite):
  1. Opaque session auth + require_admin
  2. /api/v1 prefix + typed errors

Phase 2 implementation:
  3. Add cryptography + CONFIG_ENCRYPTION_KEY startup validation
  4. Migration 0002: provider_configs, model_profiles, runtime_settings
  5. SecretCipher + ProviderPolicy
  6. TrustedRuntimeConfigService (mutations, encryption, guards)
  7. TrustedRuntimeResolver (private resolve only)
  8. GET/PUT/PATCH/POST/DELETE admin runtime-settings routes
  9. Integration tests per Phase 2 §14 (no outbound HTTP)
  10. OpenAPI snapshot — no credential fields

Before browser admin settings (Phase 8 prep):
  11. Map legacy admin UI flows to new unified API
  12. Replace secret_status/env-var display with isConfigured summaries
  13. Remove connectivity test buttons or gate behind runtime phase
  14. Document bedrock_openai → bedrock + Region migration

Before domain/document cutover (Phase 3–5):
  15. Wire domain creation to resolve_embedding_profile(profile_id)
  16. Wire indexing/chat to TrustedRuntimeResolver — never read provider tables directly
  17. Never write domain.env; inject secrets at adapter call time only
  18. Define parser adapter defaults for deferred JSON config (Phase 4)

Before legacy settings cutover:
  19. Prove member 403 on all Phase 2 routes
  20. Prove no credential/ciphertext in any response or OpenAPI
  21. Prove active synthesis delete returns 409
  22. Prove Reducto parser blocked without Reducto credential
```

---

## 7. Trusted Runtime Resolution — What It Entails

Phase 2 replaces legacy scattered config reads with a **single private resolver**. Concretely:

```text
Admin mutation:
  PUT /providers/openai { secret }
  → encrypt → provider_configs.secret_ciphertext
  POST /model-profiles { purpose, providerKind, modelId }
  PATCH /runtime-settings { activeSynthesisProfileId, activeParserKind }

Future runtime caller (Phase 3+):
  TrustedRuntimeResolver.resolve_active_synthesis()
  → read runtime_settings.active_synthesis_profile_id
  → load model_profiles row (purpose=synthesis)
  → load provider_configs row
  → decrypt secret if required
  → return ResolvedModelProfile (never serialized to HTTP)

Same pattern for:
  resolve_embedding_profile(profile_id)  — Phase 3 domain creation
  resolve_active_parser()                — Phase 4 document parsing
```

**What legacy lacked:** Multiple services (`AIModelSettingsService`, `DocumentParserSettingsService`, `ActiveSynthesisProfileResolver`, `ModelProfileResolver`) could read secrets; env fallback existed; synthesis required version-pinned credentials; decrypted secrets were written to `domain.env`.

**What Phase 2 must prove in tests:**

1. Resolver returns decrypted secret only inside server-side tests — never in HTTP response.
2. No `httpx` or provider SDK call during save, update, delete, or resolve.
3. Active synthesis activation fails when provider credential missing.
4. Reducto parser selection fails when Reducto credential missing.
5. Docling parser resolves with `providerSecret=null`.
6. Ollama profile resolution fails when `OLLAMA_BASE_URL` unset.
7. Active synthesis profile cannot be deleted (409).

---

## 8. Provider Connectivity Test — Analysis

### Legacy behavior

Legacy exposes three test paths:

- `POST /admin/ai-settings/provider-secrets/{name}/test` — httpx GET to `{base_url}/models`
- `POST /admin/ai-settings/profiles/{id}/test` — local secret presence check
- `POST /admin/document-parser-settings/profiles/{id}/test` — Reducto client connectivity

The provider secret test makes real network calls during admin configuration.

### Should Phase 2 include connectivity tests?

**No — not in Phase 2 implementation.**

| Factor | Assessment |
|---|---|
| Phase 2 has no provider adapter | Test would duplicate Phase 5/7 HTTP client behavior |
| Save contract is local shape only | `isConfigured` means ciphertext exists, not provider accepted |
| Legacy test uses profile `base_url` | Greenfield removes URL from profiles — test logic must change anyway |
| False confidence risk | Key can pass `/models` but fail embedding or Bedrock model access |

### When to add it

| Trigger | Action |
|---|---|
| Phase 5/7 provider adapter ships | Add optional `POST .../providers/{kind}/test-connection` reusing same adapter |
| Browser admin settings ships | UI "Test connection" calls that route |
| Bedrock Region/model access errors in production | Test must validate Region + model capability, not generic OpenAI-compat probe |

Do not copy legacy httpx `/models` probe into Phase 2. Document the decision (already in plan §14.4).

---

## 9. Parser Config Deferral — Analysis

### Legacy behavior

Legacy stores parser-specific tuning in `document_parser_profiles.config`:

```text
Docling: generate_picture_images, generate_page_images, images_scale
Reducto: chunking mode, filter_blocks, table_output_format, summarize_figures, return_images
```

Admin selects a parser **profile** (e.g. `docling-local`, `reducto-cloud`), not just a provider kind.

### Phase 2 behavior

Only `activeParserKind: docling | reducto` on `runtime_settings`. No JSON config.

### Recommendation

Accept for Phase 2. Phase 4 must decide:

1. **Code defaults** — ship sensible defaults in Docling/Reducto adapters (preferred for YAGNI).
2. **Env overrides** — deployment tuning only, not admin API.
3. **Admin config extension** — only if product requires per-deployment parser tuning without redeploy.

Do not add `document_parser_profiles` table back into Phase 2.

---

## 10. Plan Amendments from This Review

Apply these updates to the Phase 2 plan before or during implementation:

1. **Phase 4 handoff note** — explicitly state where deferred parser JSON config lands (code defaults vs later admin surface).
2. **Phase 8 handoff note** — record admin UI workflow changes: no connectivity test, no runtime sync, no global embedding default, unified settings page.
3. **Migration note** — document `bedrock_openai` → `bedrock`, slug profile IDs → UUID, secret_name → provider_kind if legacy DB import is ever attempted.
4. **Non-negotiable** — no `os.getenv()` credential fallback, no `domain.env`, no caller-controlled secret names (extends Phase 2 rules 19–21).

---

## Related docs

| Doc | Purpose |
|---|---|
| [`ce-p2-admin-configs-runtime-settings.md`](../ce-p2-admin-configs-runtime-settings.md) | Canonical Phase 2 implementation plan |
| [`p21-core-rules.md`](p21-core-rules.md) | Junior dev rule cheat sheet |
| [`p22-architecture-diagrams.md`](p22-architecture-diagrams.md) | ASCII architecture diagrams |
| [`p13-legacy-greenfield-architecture-review.md`](../p1/p13-legacy-greenfield-architecture-review.md) | Phase 1 legacy comparison |
| [`.references/review/context-engine-review.md`](../../.references/review/context-engine-review.md) | Legacy production-readiness review |
| [`ce-development-plan.md`](../ce-development-plan.md) | Full greenfield phase map |
