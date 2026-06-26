# Legacy vs. Greenfield Rebuild Architecture Review

Review the current/legacy codebase alongside the greenfield rebuild of the same product.

Act as a senior software architect and developer. Identify where the rebuild preserves the intended product behavior, where it improves the architecture, and where it has introduced regressions, unnecessary complexity, missing functionality, or design drift.

## Objective

Determine whether the greenfield rebuild is a cleaner, lower-entropy, production-ready implementation of the original system without losing essential capabilities or changing the core product intent.

Prioritize DRY, KISS, YAGNI, explicit ownership boundaries, and low long-term technical debt.

## Review Scope

Compare both codebases across the specified phase plan 


## Required Analysis

For every meaningful difference, classify it as one of:

1. **Intentional improvement** — cleaner or safer than the legacy implementation.
2. **Functional regression** — capability or user workflow lost or weakened.
3. **Architecture regression** — increased coupling, unclear ownership, duplication, or fragility.
4. **Product/design drift** — rebuild changes the intended behavior or operating model.
5. **Incomplete migration** — legacy behavior was partially carried over but remains inconsistent.
6. **Unnecessary complexity** — abstraction, subsystem, configuration, or workflow that should be removed or simplified.
7. **Legacy debt intentionally not carried forward** — old behavior that should remain excluded.

Do not assume feature parity is always desirable. Recommend retaining only functionality that supports the defined product objective.

## Output Format

### 1. Executive Assessment
- Is the greenfield rebuild materially better than the legacy codebase?
- Does it preserve the core product correctly?
- What are the highest-risk gaps before it can replace the legacy system?

### 2. Product and Functional Parity Matrix

| Area / Workflow | Legacy Behavior | Greenfield Behavior | Assessment | Required Action |
|---|---|---|---|---|

### 3. Architecture Comparison

| Layer | Legacy Design | Greenfield Design | Better / Worse / Neutral | Reasoning |
|---|---|---|---|---|

Include frontend, backend, database, storage, workers, integrations, deployment, and observability.

### 4. Findings by Priority

For each finding include:

- ID
- Priority: Blocker / High / Medium / Low
- Classification
- Evidence from both codebases
- Why it matters
- Lean recommendation
- Whether it must be fixed before cutover

### 5. Unnecessary Complexity to Remove

Identify code, abstractions, services, tables, endpoints, configuration, or workflows that can be deleted or collapsed without compromising required functionality.

Favor the smallest stable design.

### 6. Cutover Readiness

State clearly:

- What is safe to replace now
- What must be migrated or rebuilt first
- What legacy behavior should be deliberately retired
- A lean ordered remediation plan for reaching greenfield cutover readiness

## Constraints

- Do not recommend broad rewrites unless strictly necessary.
- Do not preserve legacy behavior merely because it exists.
- Avoid speculative features and enterprise-style overengineering.
- Prefer explicit, boring, maintainable designs over flexible but complex abstractions.
- Ground every conclusion in concrete code evidence from both repositories.