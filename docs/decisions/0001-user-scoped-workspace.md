# ADR 0001: Keep application data personal and user-scoped

- Status: Accepted in current implementation
- Date: Not recorded

## Context

Zohra currently implements a personal study workspace. The schema associates user-created resources, tasks, course structures, conversations, preferences, and recognition requests with a user.

## Decision

Represent ownership using `userId` relations and enforce access in server-side handlers using the authenticated session. Shared workspaces and team permissions are outside this current model.

## Alternatives considered

- Shared organizations, membership roles, and per-resource sharing would require a different authorization and data model; these are not implemented.

## Consequences

- User-owned reads and mutations must be scoped by the session user on the server.
- Future sharing requires an explicit membership/permission design and migration; it must not be approximated with client-side filtering.
- User deletion cascades relational records, so external objects require a separate cleanup step.
