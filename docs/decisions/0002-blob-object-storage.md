# ADR 0002: Store uploaded bytes in Vercel Blob

- Status: Accepted in current implementation
- Date: Not recorded

## Context

Uploaded documents and media can be much larger than ordinary relational data and need to be read after upload for private viewing and processing.

## Decision

Store file bytes in Vercel Blob and store resource metadata, ownership, processing state, checksum, and a storage key in PostgreSQL. Use a server-authorized client-upload flow and owner-checked server routes for private file access.

## Alternatives considered

- Storing file bytes in PostgreSQL or serving public object URLs is not the current implementation.

## Consequences

- PostgreSQL backups do not include uploaded file bytes; storage operations need separate retention and recovery planning.
- Upload, deletion, and account deletion span two services and are not a single database transaction.
- Blob token configuration is required for file workflows. Keep the token server-side.
