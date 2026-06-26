# Phase-Scoped Legacy vs. Greenfield PRD Review

Review the legacy product alongside the greenfield rebuild for **one selected delivery phase**.

Act as a senior product architect, software architect, and senior developer.

Your purpose is to determine whether the selected greenfield phase delivers the right product capability more cleanly than the legacy system, without losing essential phase-relevant behavior, changing approved product intent, or pulling unnecessary future scope into the current build.

This is a **phase-scoped product and PRD review**, not a broad whole-system audit.

---

## Objective

For the selected phase, reconstruct:

1. **What the legacy system actually affords** for the relevant product area.
2. **What the greenfield phase is intended to afford**.
3. **What the greenfield phase currently affords in implementation**.
4. **Whether the delta is correct**: retain, simplify, rebuild differently, defer, or retire.

Determine whether the greenfield phase is:

* lower entropy;
* simpler to operate and maintain;
* faithful to approved product intent;
* sufficiently complete for its acceptance gate;
* compatible with preceding and subsequent phases;
* free from unnecessary abstractions, duplicate ownership, and premature scope.

Prioritize:

* DRY
* KISS
* YAGNI
* explicit ownership
* clear user outcomes
* minimal stable workflows
* maintainable, boring implementation
* low operational and technical debt

Do not assume full legacy feature parity is desirable.

---

# 1. Review Inputs

Review these inputs before making findings:

| Input                     | Required Detail                                                                               |
| ------------------------- | --------------------------------------------------------------------------------------------- |
| Selected phase            | Phase number, title, and intended vertical-slice outcome                                      |
| Phase plan                | Scope, acceptance criteria, test gate, dependencies, and explicit deferrals                   |
| Legacy implementation     | Repository, branch, commit, relevant modules, tests, contracts, schemas, and deployment files |
| Greenfield implementation | Repository, branch, commit, relevant modules, tests, contracts, schemas, and deployment files |
| Product ground truth      | Current product definition, ADRs, approved decisions, and operating constraints               |
| Prior phases              | Contracts and invariants the selected phase must preserve                                     |
| Later phases              | Only their declared dependencies and explicit deferrals                                       |
| Prior reviews             | Reference only; validate independently before relying on any finding                          |

State the reviewed repository references and evidence sources at the beginning of the report.

---

# 2. Scope Rules

## Primary Scope

Review only:

* the selected phase’s intended outcome;
* product capabilities necessary to achieve that outcome;
* related legacy workflows;
* relevant user and admin behavior;
* state, data, API, integration, and operational behavior required by the phase;
* acceptance criteria and test gate;
* predecessor contracts the phase must preserve;
* downstream contracts the phase must safely enable.

## Outside Scope Unless Directly Affected

Do not broadly review:

* unrelated legacy modules;
* future features explicitly deferred;
* general UI polish;
* hypothetical scaling requirements;
* speculative integrations;
* enterprise infrastructure not required by the phase;
* redesigns unrelated to the selected outcome.

## Deferred Does Not Equal Regression

A capability absent from the greenfield phase is **not a regression** when it is explicitly assigned to a later phase.

Only flag an omitted future capability when the selected phase:

1. cannot function without it;
2. creates a contract that blocks it;
3. partially implements it inconsistently;
4. violates an approved product boundary;
5. creates duplicate ownership that future phases must undo.

---

# 3. Evidence and Truth Hierarchy

Separate all conclusions into:

| Evidence State             | Meaning                                                                    |
| -------------------------- | -------------------------------------------------------------------------- |
| Implemented and verified   | Confirmed in executable code, tests, runtime behavior, or active contracts |
| Implemented but unverified | Present in code but unsupported by tests or reliable execution evidence    |
| Documented target          | Approved requirement not yet implemented                                   |
| Inferred                   | Reasonable interpretation, clearly labelled as inference                   |
| Legacy artifact            | Existing behavior not proven to be intentional or worth retaining          |
| Contradiction              | Code, documentation, tests, or contracts conflict                          |

Use this priority order when evidence conflicts:

```text
Executable behavior and tests
→ active API/data contracts
→ schema and migration behavior
→ approved phase plans and ADRs
→ current product documentation
→ previous reviews or comments
```

Do not describe inferred intent as implemented product behavior.

---

# 4. Phase Contract Extraction

Before comparing legacy and greenfield, extract the selected phase contract.

| Contract Element                                 | Phase Requirement | Evidence |
| ------------------------------------------------ | ----------------- | -------- |
| Phase outcome                                    |                   |          |
| Target user/admin outcome                        |                   |          |
| Actors and permissions                           |                   |          |
| In-scope workflows                               |                   |          |
| Required inputs and outputs                      |                   |          |
| Required state transitions                       |                   |          |
| Canonical owners                                 |                   |          |
| Required integrations                            |                   |          |
| Data/storage ownership                           |                   |          |
| Required failure behavior                        |                   |          |
| Retry, cancellation, deletion, or recovery rules |                   |          |
| Acceptance criteria / test gate                  |                   |          |
| Explicit deferrals                               |                   |          |
| Next-phase contracts enabled                     |                   |          |

Then state:

```text
Phase success:
[One concise outcome statement.]

Phase failure:
[What would mean the phase is not complete.]

Explicitly not required in this phase:
[List deferred capabilities.]
```

---

# 5. Legacy Phase PRD Reconstruction

Reconstruct the **legacy product behavior relevant to this phase only**.

Do not mistake implementation detail for product value. Focus on what users, administrators, and operators can actually do or depend on.

## Legacy Phase Capability Matrix

| Capability / Workflow | Actual Legacy Behavior | Evidence | User or Operator Value | Keep / Simplify / Rebuild / Retire |
| --------------------- | ---------------------- | -------- | ---------------------- | ---------------------------------- |

For each relevant capability, identify:

* intended behavior;
* actual implemented behavior;
* undocumented or accidental behavior;
* known failure or edge-case behavior;
* legacy debt;
* dependencies on other legacy subsystems;
* whether the behavior is essential to the selected phase.

## Legacy Phase PRD

Write:

```text
# Legacy Phase PRD — Reconstructed from Implementation
```

Include:

* purpose and user outcome;
* primary actors;
* workflows;
* permissions;
* inputs and outputs;
* data and state ownership;
* integrations;
* operational assumptions;
* failure behavior;
* explicit legacy debt;
* non-goals or unsupported behavior.

This PRD must describe reality, not aspirational documentation.

---

# 6. Greenfield Phase PRD Reconstruction

Reconstruct the selected phase’s intended and current greenfield product behavior.

Clearly distinguish:

| State              | Meaning                                                  |
| ------------------ | -------------------------------------------------------- |
| Implemented        | Exists and is supported by code/tests                    |
| Partial            | Exists but fails part of the phase contract              |
| Planned            | Approved requirement not yet implemented                 |
| Deferred           | Explicitly outside current phase                         |
| Missing or unclear | Needed for phase completion but absent or underspecified |

## Greenfield Phase Capability Matrix

| Capability / Workflow | Intended Behavior | Current Implementation State | Evidence | Acceptance-Gate Status |
| --------------------- | ----------------- | ---------------------------- | -------- | ---------------------- |

## Greenfield Phase PRD

Write:

```text
# Greenfield Phase PRD — Intended and Implemented Scope
```

Include:

* phase purpose;
* target users and outcomes;
* workflows;
* permissions;
* inputs and outputs;
* canonical state ownership;
* integrations;
* operational behavior;
* failure/retry/delete behavior where relevant;
* known implementation gaps;
* explicit deferrals;
* next-phase contracts enabled.

Do not include speculative future requirements.

---

# 7. Product Affordance Comparison

Compare what each system allows the relevant actor to accomplish.

| Product Outcome / Workflow | Legacy Affordance | Greenfield Affordance | Delta Classification | Correct Decision | Required Action |
| -------------------------- | ----------------- | --------------------- | -------------------- | ---------------- | --------------- |

Use one classification for every material difference:

1. **Intentional improvement**
   Greenfield is simpler, safer, clearer, or more maintainable.

2. **Functional regression**
   An essential phase-relevant user or operator capability is lost or weakened.

3. **Architecture regression**
   Greenfield introduces unclear ownership, duplication, coupling, fragility, or hidden dependencies.

4. **Product/design drift**
   Greenfield changes the approved product boundary, workflow, or operating model.

5. **Incomplete migration**
   Required behavior exists partially, inconsistently, or without its necessary supporting contract.

6. **Unnecessary complexity**
   Greenfield or legacy includes abstractions, services, state, workflows, or configuration that do not support the phase outcome.

7. **Legacy debt intentionally retired**
   Legacy behavior is correctly excluded because it does not support the product objective.

8. **Deferred by design**
   Capability belongs to a later approved phase and should not be added now.

For every legacy capability not retained, answer:

```text
Is it required for the selected phase outcome?
Does it provide meaningful user or operational value?
Should it be retained, rebuilt differently, simplified, deferred, or retired?
What evidence supports that decision?
```

---

# 8. Architecture Review Only Where It Explains Product Risk

Review architecture only to explain whether the phase can deliver and sustain the intended product behavior.

| Boundary or Layer | Legacy Design | Greenfield Design | Better / Worse / Neutral | Evidence | Product Impact |
| ----------------- | ------------- | ----------------- | ------------------------ | -------- | -------------- |

Inspect only relevant areas:

* frontend/client behavior;
* API and server boundaries;
* authorization;
* configuration and secrets;
* data models and migrations;
* storage;
* background work;
* external integrations;
* lifecycle/state transitions;
* observability and audit;
* deployment and operational controls;
* testing.

Focus on:

* canonical ownership;
* duplicate state;
* dependency direction;
* explicit contracts;
* data integrity;
* authorization boundaries;
* retry/recovery/delete correctness;
* operational clarity;
* ease of testing;
* whether the design creates downstream rework.

Do not recommend architecture for hypothetical scale or flexibility.

---

# 9. Cross-Phase Compatibility

Verify that the phase fits the overall delivery sequence.

| Check                                                                  | Result | Evidence | Required Action |
| ---------------------------------------------------------------------- | ------ | -------- | --------------- |
| Preserves predecessor contracts                                        |        |          |                 |
| Preserves authorization boundaries                                     |        |          |                 |
| Uses one canonical owner per concern                                   |        |          |                 |
| Avoids duplicate state and source-of-truth conflicts                   |        |          |                 |
| Meets its own acceptance gate independently                            |        |          |                 |
| Does not require deferred functionality to work                        |        |          |                 |
| Does not prematurely implement future-phase scope                      |        |          |                 |
| Creates stable contracts for the next phase                            |        |          |                 |
| Supports safe failure, retry, cancellation, and cleanup where required |        |          |                 |

Flag any implementation that causes later phases to inherit avoidable debt.

---

# 10. Findings by Priority

For each material finding, use this format:

```text
### [PHASE-ID] — [Finding Title]

Priority: Blocker | High | Medium | Low
Classification: [classification]
Phase impact: Blocks phase acceptance | Required before next phase | Can follow later | Retire deliberately

Phase contract:
- ...

Legacy evidence:
- ...

Greenfield evidence:
- ...

Why it matters:
- ...

Lean recommendation:
- ...

Do not:
- ...
```

Priority definitions:

* **Blocker** — selected phase cannot satisfy its promised outcome or test gate.
* **High** — serious product, security, data, operational, or cutover risk.
* **Medium** — meaningful inconsistency, maintainability issue, or weakened workflow.
* **Low** — non-blocking cleanup, naming, test coverage, or local simplification.

---

# 11. Unnecessary Complexity to Remove

Identify only complexity relevant to the selected phase.

| Item | Exists In | Why It Is Unnecessary | Lean Replacement | Safe to Remove Now? |
| ---- | --------- | --------------------- | ---------------- | ------------------- |

Favor:

```text
many sources of truth → one canonical owner
duplicate endpoints → one canonical contract
generic abstraction → direct phase-specific implementation
multi-step workflow → smallest safe state machine
configuration option → approved fixed decision
new subsystem → existing trusted boundary
manual reconciliation → explicit lifecycle transition where sufficient
```

Do not add generic frameworks, extensibility layers, services, queues, plugins, or configuration surfaces unless they are required by the selected phase’s real acceptance criteria.

---

# 12. Phase Readiness and Decision

State clearly:

## Safe to Replace Now

Legacy behavior that greenfield can replace for this phase today.

## Must Be Completed Before Phase Acceptance

Exact gaps preventing the selected phase from passing its acceptance criteria.

## Must Be Completed Before the Next Phase

Contracts, data, cleanup behavior, or technical safeguards needed by the next phase.

## Must Be Deliberately Retired

Legacy behavior that should not survive.

## Correctly Deferred

Capabilities intentionally absent because they belong to a later phase.

---

# 13. Lean Remediation Plan

Provide the smallest ordered plan needed to complete this phase.

| Order | Work Item | Why Now | Dependency | Acceptance Criteria | Phase Impact |
| ----- | --------- | ------- | ---------- | ------------------- | ------------ |

Rules:

* Do not recommend a broad rewrite unless unavoidable.
* Prefer small vertical corrections.
* Fix product and ownership gaps before implementation polish.
* Eliminate duplicate state before adding new state.
* Do not pull later-phase features forward.
* Add focused tests only for behavior required by this phase.
* Include a direct phase-go/no-go decision.

---

# Final Verdict

End with exactly:

```text
## Final Phase Verdict

### Selected phase
[Phase number and title]

### Is the greenfield phase materially better than legacy?
[Yes / No / Conditionally, with evidence.]

### Does it preserve the correct phase-level product intent?
[Yes / No / Conditionally, with evidence.]

### Does it pass its approved acceptance gate?
[Pass / Partial / Fail]

### Is it safe to proceed to the next phase?
[Yes / No / Conditionally, with exact conditions.]

### Highest-risk gaps
1. ...
2. ...
3. ...

### Legacy behavior correctly retired
1. ...
2. ...
3. ...

### Minimum path to phase acceptance
1. ...
2. ...
3. ...
```

Be decisive. Do not turn future-phase deferrals into current defects. Do not preserve legacy behavior simply because it exists. Ground every conclusion in direct implementation and approved phase-plan evidence.
