# Context Engine — Phase 2 PRD

## Trusted Provider, Model, and Parser Configuration

**Status:** Approved greenfield product requirement
**Depends on:** Phase 1 — Trusted Application Foundation
**Primary users:** Administrators
**Non-admin users:** No access
**Delivery mode:** API-first. No browser client.

---

## 1. Problem

Context Engine needs trusted runtime configuration before domains, documents, indexing, retrieval, or chat can exist.

Legacy settings mix provider secrets, model settings, endpoint URLs, free-form fields, revision workflows, and runtime behavior. This creates config drift, unclear ownership, secret exposure risk, and unnecessary state.

Phase 2 creates one narrow trusted configuration boundary.

```text
Admin
→ Context Engine API
→ encrypted provider credentials
→ explicit model allowlist
→ active synthesis selection
→ active parser selection
→ private runtime resolution
```

---

## 2. Product Outcome

Administrator can configure approved providers, rotate credentials, define usable synthesis and embedding models, choose one active synthesis profile, choose active parser, inspect safe summaries.

System resolves trusted config privately. Browser, members, documents, domains, LightRAG, workers, and provider SDKs do not exist in this phase.

---

## 3. Goals

Phase 2 must deliver:

1. Admin-only provider configuration.
2. Encrypted provider credentials stored in application DB.
3. Closed provider set:

   * OpenAI
   * Amazon Bedrock
   * Ollama
   * Reducto
4. Explicit admin-created model profile allowlist.
5. One global active synthesis profile, or none.
6. One global active parser:

   * Docling default
   * Reducto only when credential configured
7. Private trusted runtime resolver.
8. Safe configuration summaries only.
9. Typed API errors.
10. No provider network calls.

---

## 4. Non-Goals

Do not build:

* Browser settings UI
* Provider SDKs
* Provider connectivity tests
* Provider model discovery
* Model catalog sync
* Domains
* Domain runtime files
* Docker lifecycle
* Documents
* Parser execution
* Queues/workers
* LightRAG
* Retrieval
* Chat/SSE
* Prompt editor
* Retrieval controls
* Provider fallback
* Credential history/versioning
* Generic plugin framework
* Generic settings table
* Generic JSON configuration blobs
* KMS/Vault
* Encryption-key rotation
* CLI/operator commands

---

## 5. Users and Permissions

| User                    | Permission                                    |
| ----------------------- | --------------------------------------------- |
| Administrator           | Read and change trusted runtime configuration |
| Member                  | No Phase 2 configuration access               |
| Anonymous               | No Phase 2 configuration access               |
| Future runtime services | Resolve private config through resolver only  |

Rules:

```text
Anonymous → 401
Member → 403
Admin → allowed
```

All Phase 2 routes require server-side `require_admin`.

---

## 6. Core Product Rules

1. Context Engine server owns trusted runtime config.
2. Provider credentials stored encrypted at rest.
3. Raw credentials never return from API.
4. Raw credentials never enter browser state.
5. Raw credentials never appear in logs, errors, OpenAPI, runtime files, Docker Compose, or plaintext DB fields.
6. Only `TrustedRuntimeResolver` decrypts provider credentials.
7. User requests cannot choose provider, model, parser, credential, endpoint, prompt, embedding model, reranker, top-k, or retrieval mode.
8. Provider set is closed. Admin cannot create arbitrary provider types.
9. Model profiles use manually entered exact provider `model_id`.
10. Model profiles never store endpoint URL, API key, secret name, arbitrary JSON, token limits, transport flags, or provider bindings.
11. One active synthesis profile exists at most.
12. No global embedding default exists.
13. Docling is default parser. No credential needed.
14. Reducto requires configured credential before activation.
15. Config save validates local shape only. No provider request occurs.
16. Config changes affect future work only.

---

## 7. Provider Policy

| Provider | Credential | Additional Config         | Endpoint Owner          | Phase 2 Use                    |
| -------- | ---------- | ------------------------- | ----------------------- | ------------------------------ |
| OpenAI   | Required   | None                      | Code                    | Synthesis or embedding profile |
| Bedrock  | Required   | AWS Region required       | Future provider adapter | Synthesis or embedding profile |
| Ollama   | None       | Deployment-owned base URL | Infrastructure          | Synthesis or embedding profile |
| Reducto  | Required   | None                      | Code                    | Parser only                    |

Rules:

```text
OpenAI:
  no admin endpoint URL

Bedrock:
  admin sets Region
  no admin endpoint URL

Ollama:
  base URL from deployment environment
  admin cannot change URL

Reducto:
  API key only
  no model profile
```

---

## 8. Core Entities

### 8.1 Provider Config

One fixed row per known provider.

```text
provider_configs
- kind
- encrypted credential, where applicable
- Bedrock Region, where applicable
- created/updated timestamps
- created/updated admin identity
```

Provider rows:

```text
openai
bedrock
ollama
reducto
```

Provider rows cannot be created, renamed, or deleted.

---

### 8.2 Model Profile

Admin-created explicit allowlist of models usable later.

```text
model_profiles
- id
- display name
- purpose: synthesis | embedding
- provider kind
- exact provider model ID
- vector dimensions for embedding only
- created/updated timestamps
- created/updated admin identity
```

Rules:

```text
Synthesis:
  vector dimensions absent

Embedding:
  vector dimensions required
  dimensions > 0

Reducto:
  model profiles forbidden

Provider kind + purpose:
  immutable after create
```

---

### 8.3 Runtime Settings

One singleton settings row.

```text
runtime_settings
- active synthesis profile ID, nullable
- active parser: docling | reducto
- updated timestamp
- updated admin identity
```

Rules:

```text
Default parser = docling
Default active synthesis = none

Active synthesis profile:
  must be synthesis profile
  provider config must be ready

Reducto parser:
  requires Reducto credential
```

---

## 9. Primary Admin Workflows

### 9.1 Configure Provider Credential

```text
Admin submits provider credential
→ API validates provider-specific request shape
→ service encrypts credential
→ DB stores ciphertext
→ API returns safe provider summary
```

Supported actions:

* Set or rotate OpenAI credential
* Set or rotate Bedrock credential and Region
* Set Ollama readiness through deployment environment
* Set or rotate Reducto credential

Credential rotation replaces existing ciphertext in same provider row.

No secret history. No revision table.

---

### 9.2 Create Model Profile

```text
Admin enters:
  display name
  purpose
  provider
  exact model ID
  vector dimensions when embedding
→ API validates local shape
→ model profile saved
```

Model profile can exist before provider credential is configured.

Unready provider profile cannot become active synthesis profile.

---

### 9.3 Select Active Synthesis Profile

```text
Admin selects one synthesis profile
→ API confirms profile exists
→ API confirms profile purpose = synthesis
→ API confirms provider config ready
→ singleton runtime setting updates
```

Admin can unset active synthesis profile.

Active synthesis profile cannot be deleted.

---

### 9.4 Select Active Parser

```text
Admin selects docling
→ valid

Admin selects reducto
→ Reducto credential required
→ valid only when configured
```

---

### 9.5 Inspect Safe Runtime Configuration

Admin can read:

* Provider kind
* Configured/not-configured state
* Bedrock Region
* Model profile metadata
* Active synthesis profile ID
* Active parser
* Update timestamps
* Updating admin identity

Admin cannot read:

* Raw credentials
* Credential ciphertext
* Encryption root
* Provider endpoint URLs from DB
* Private resolved runtime config

---

## 10. Private Runtime Resolution

Future domain, parser, indexing, and chat code use one private boundary:

```text
TrustedRuntimeResolver
```

Resolver supports:

```text
resolve_active_synthesis()
resolve_embedding_profile(profile_id)
resolve_active_parser()
```

Resolver returns private data only:

```text
model profile
provider kind
exact model ID
embedding dimensions
provider credential where required
Bedrock Region where required
Ollama deployment URL where required
```

Resolver output:

```text
never API response
never serialized
never logged
never stored
never cached
never browser-visible
```

No later service reads provider config tables directly.

---

## 11. API Requirements

All routes:

```text
/api/v1/admin/runtime-settings
```

### Required endpoints

| Method | Route                            | Purpose                                             |
| ------ | -------------------------------- | --------------------------------------------------- |
| GET    | `/api/v1/admin/runtime-settings` | Read safe full config                               |
| PUT    | `/providers/{provider_kind}`     | Set or rotate known provider config                 |
| POST   | `/model-profiles`                | Create model profile                                |
| PATCH  | `/model-profiles/{profile_id}`   | Update display name/model ID/dimensions where valid |
| DELETE | `/model-profiles/{profile_id}`   | Delete unprotected model profile                    |
| PATCH  | `/`                              | Set active synthesis profile and/or parser          |

### Error contract

| HTTP | Code                    | Meaning                     |
| ---: | ----------------------- | --------------------------- |
|  401 | `unauthenticated`       | Missing/invalid session     |
|  403 | `forbidden`             | Member access attempt       |
|  404 | `not_found`             | Unknown provider/profile    |
|  409 | `conflict`              | Protected profile deletion  |
|  422 | `validation_failed`     | Malformed request           |
|  422 | `configuration_invalid` | Invalid config relationship |
|  500 | `internal_error`        | Safe unexpected failure     |

Errors never expose provider, encryption, DB, endpoint, or stack-trace details.

---

## 12. Security Requirements

| Requirement        | Rule                                   |
| ------------------ | -------------------------------------- |
| Credential storage | Fernet-encrypted DB ciphertext only    |
| Encryption root    | Deployment environment only            |
| Decryption         | Resolver only                          |
| API output         | Safe summaries only                    |
| Browser exposure   | Forbidden                              |
| Logging            | Raw secrets forbidden                  |
| Runtime files      | No provider secret output              |
| Docker Compose     | No provider credential mount           |
| Provider requests  | Forbidden in Phase 2                   |
| URLs               | No admin-controlled endpoint URL       |
| Secret names       | No caller-controlled secret identifier |
| Authorization      | Admin-only server enforcement          |

API startup must fail when encryption root missing or invalid.

---

## 13. Acceptance Criteria

Phase accepted only when all pass:

```text
1. Phase 1 auth/session test gate still passes.
2. DB migration creates trusted config tables and seeded rows.
3. API startup fails with missing/invalid encryption root.
4. Admin configures OpenAI credential.
5. DB stores ciphertext, never raw credential.
6. Admin rotates same provider credential in place.
7. Admin configures Bedrock credential + valid Region.
8. Invalid provider or Region shape rejects.
9. Admin creates synthesis model profile.
10. Admin creates embedding profile with positive vector dimensions.
11. Reducto model profile rejects.
12. Admin activates one ready synthesis profile.
13. Unready provider profile cannot activate.
14. Admin selects Docling parser.
15. Reducto parser rejects without Reducto credential.
16. Resolver resolves active synthesis, requested embedding, active parser.
17. Resolver rejects missing/invalid config safely.
18. Member gets 403 on every Phase 2 route.
19. Anonymous gets 401 on every Phase 2 route.
20. Active synthesis profile delete returns 409.
21. API/OpenAPI responses expose no credential or ciphertext.
22. Tests make zero provider network calls.
23. API, unit, integration, Compose, OpenAPI tests pass.
```

---

## 14. Dependencies and Future Contracts

### Phase 3 — Domains

```text
Admin creates domain
→ selects one embedding profile
→ domain stores embedding profile ID
```

Embedding profile cannot later change/delete once referenced by domain.

### Phase 4 — Documents

```text
Document intake
→ snapshots active parser
→ resolves active parser
→ parser normalizes content
```

### Phase 5 — Indexing

```text
Domain indexing
→ resolves domain embedding profile
→ private provider adapter
→ LightRAG handoff
```

### Phase 7 — Chat

```text
Chat turn
→ resolves active synthesis profile once
→ freezes resolved config for turn
→ synthesis retry uses same frozen config
```

---

## 15. Success Metrics

Phase succeeds when:

```text
Admin can configure trusted runtime settings without provider/network dependency.

Members cannot inspect or change config.

Credentials stay encrypted and private.

Future phases have one resolver, one config owner, one model allowlist.

No config abstraction exists that must later be removed.
```

---

## 16. Final Boundary

```text
Phase 2 delivers:

known provider config
→ encrypted credential
→ explicit model profiles
→ active synthesis profile
→ active parser
→ private trusted resolver
→ safe admin API
→ tests

Phase 2 excludes:

browser
→ domains
→ runtime lifecycle
→ documents
→ parser execution
→ provider calls
→ queues
→ LightRAG
→ retrieval
→ chat
```
