# Architecture decisions

This log records notable choices visible in the current implementation. It is not evidence of the original product decision process. Update entries when implementation changes or a decision is revisited.

## ADR index

| ID | Decision | Status |
| --- | --- | --- |
| [ADR 0001](decisions/0001-user-scoped-workspace.md) | Keep application data personal and user-scoped | Accepted in current implementation |
| [ADR 0002](decisions/0002-blob-object-storage.md) | Store uploaded bytes in Vercel Blob and metadata in PostgreSQL | Accepted in current implementation |
| [ADR 0003](decisions/0003-bounded-document-extraction.md) | Extract bounded text during resource processing | Accepted in current implementation |
| [ADR 0004](decisions/0004-gemini-study-assistant.md) | Use Gemini for explicitly contextualized study chat | Accepted in current implementation |

New decisions should use the [ADR template](decisions/0000-template.md). Record context and consequences, not just the selected technology.
