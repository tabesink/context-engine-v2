# Private Trusted Tuntime Resolver

Server-owned knowledge platform. Admin configures trusted runtime; members use chat and retrieval without choosing providers, models, or credentials.

## Language

### Trusted runtime configuration

Admin-managed provider credentials, model allowlist, active synthesis profile, and parser selection stored encrypted in PostgreSQL.

_Avoid_: AI settings, parser settings (legacy split names)

### Trusted runtime resolver

The sole private server-side boundary that reads trusted runtime configuration from the database, decrypts provider credentials when required, and returns in-memory resolved config for future runtime work (chat, parsing, indexing). Not exposed over HTTP.

_Avoid_: runtime resolver (without "trusted"), config service (ambiguous — use **Trusted runtime config service** for writes)

Also called **private trusted runtime resolver** — "private" describes behavior (no HTTP, no serialization), not a separate component.

### Trusted runtime config service

Admin mutation path: encrypts credentials, validates profiles and runtime settings, writes to the database. Does not decrypt for runtime use.

_Avoid_: settings service, AIModelSettingsService (legacy)

### Resolved model profile

Private in-memory result of resolving a synthesis or embedding model profile: profile identity, provider kind, model ID, dimensions, decrypted credential, Bedrock region, or Ollama base URL. Never serialized, logged, cached, stored, or returned to clients.

### Resolved parser

Private in-memory result of resolving the active parser: Docling (no credential) or Reducto (decrypted credential).

### Secret cipher

Fernet encrypt/decrypt boundary using `CONFIG_ENCRYPTION_KEY`. Encrypt on admin write; decrypt only inside **Trusted runtime resolver**.

_Avoid_: SecretCryptoService (legacy)

## Relationships

- **Trusted runtime config service** writes **Trusted runtime configuration**; **Trusted runtime resolver** reads it.
- Only **Trusted runtime resolver** calls **Secret cipher** decrypt.
- **Resolved model profile** and **Resolved parser** are outputs of **Trusted runtime resolver** only.
- Phase 7 chat → `resolve_active_synthesis()`; Phase 3/5 domains → `resolve_embedding_profile()`; Phase 4 documents → `resolve_active_parser()`.
- No later service reads provider config tables directly or writes runtime secret files (e.g. `domain.env`).

## Resolver methods

| Method | Used by | Returns |
|--------|---------|---------|
| `resolve_active_synthesis()` | Phase 7 chat | **Resolved model profile** for global active synthesis |
| `resolve_embedding_profile(profile_id)` | Phase 3/5 domain create and indexing | **Resolved model profile** for requested embedding profile |
| `resolve_active_parser()` | Phase 4 document parsing | **Resolved parser** (docling or reducto) |

## Example dialogue

> **Dev:** "Where does chat get the OpenAI API key?"
> **Domain expert:** "Not from the admin API or provider `.env`. **Trusted runtime resolver** decrypts the credential from **Trusted runtime configuration** at private call time and passes a **Resolved model profile** to the synthesis adapter."

> **Dev:** "Can a member read runtime config via GET?"
> **Domain expert:** "No. Admin routes return safe summaries only (`isConfigured`, no ciphertext). Decryption happens only inside **Trusted runtime resolver** for server-side runtime callers."

## Flagged ambiguities

- **Private trusted runtime resolver** and **Trusted runtime resolver** are the same concept — prefer **Trusted runtime resolver**.
- Legacy **Model profile resolver** accepted caller-supplied profile IDs; greenfield resolver does not (fixes RAG-002).
- Legacy decrypted secrets into `domain.env`; greenfield injects secrets at adapter call time only (fixes RAG-007).
- `isConfigured` means ciphertext exists in DB, not that the provider accepted the key — connectivity tests belong in later runtime phases.
