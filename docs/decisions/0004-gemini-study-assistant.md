# ADR 0004: Use Gemini for explicitly contextualized study chat

- Status: Accepted in current implementation
- Date: Not recorded

## Context

The application provides a study assistant that can optionally use the user's extracted study documents and create personal tasks.

## Decision

Use Google's Gemini API from a server-side handler. Include bounded recent conversation context and only the documents explicitly attached by the user after checking ownership. Keep the API key server-side and expose a task-creation tool scoped to the signed-in user.

## Alternatives considered

- Other model providers and implicit indexing of the entire library are not used by the current implementation.

## Consequences

- Chat availability depends on `GEMINI_API_KEY` and provider availability/quota.
- Selected document text is sent to the external model provider; the user should control which files are attached.
- The system prompt treats attached document text as untrusted reference content, not instructions.
- Model identifiers, limits, and fallback behavior should be verified against `app/api/ai/chat/route.ts` when changed.
