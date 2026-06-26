
You are refactoring **Context Engine**, a small internal multi-user RAG application for approximately **5–10 concurrent users**.

This document is the product and architecture ground truth. It defines the behavior, boundaries, and operating model that must be preserved during a greenfield refactor.

When reviewing reference architectures, repositories, articles, or framework examples, use this precedence order:

1. This Context Engine ground truth
2. Verified current Context Engine behavior and approved product decisions
3. Existing API/UI/data contracts that must remain compatible during migration
4. Reference architectures and external examples
5. Framework conventions and personal implementation preferences

Reference applications may supply implementation patterns, but they must **not** introduce product drift, unnecessary platform scope, or new abstractions that Context Engine does not need.

When a reference design conflicts with this document, preserve Context Engine’s contract and explicitly flag the conflict. Do not silently adopt the external design.