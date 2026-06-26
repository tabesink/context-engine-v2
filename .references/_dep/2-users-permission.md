### Standard users

Standard authenticated users may:

* view available knowledge domains;
* submit questions against active domains;
* inspect retrieved evidence and navigate to source material;
* view session-scoped accumulated context from their current chat interaction.

Standard users may not:

* upload, retry, cancel, or delete documents;
* create, start, stop, or delete domains;
* change providers, model profiles, parsers, embeddings, or retrieval defaults;
* access operational logs, secrets, deployment controls, or other administrative data.

### Administrators

Administrators own all write and operational actions:

* create, start, stop, and delete knowledge domains;
* upload, retry, cancel, archive, or delete documents;
* configure providers, provider credentials, parser options, and model profiles;
* select the one global active chat synthesis profile;
* inspect safe operational diagnostics, jobs, and lifecycle history;
* resolve failed or stuck ingestion/lifecycle operations.

### Isolation model

Context Engine currently uses a **shared trusted corpus** model.

All authenticated users may query and read the same ready documents in active domains. This is intentional. Do not introduce per-user document ownership, organization tenancy, private workspaces, ACL matrices, or enterprise tenancy abstractions unless explicitly approved as a separate product change.

All authorization must still be enforced server-side. Hidden UI controls are never sufficient authorization.