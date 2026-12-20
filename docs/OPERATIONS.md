# Operations

For prerequisites, local installation, the full environment-variable table, and package commands, follow [`zohra-prjct/README.md`](../zohra-prjct/README.md). This guide records release and operational procedures.

## Required services and configuration

Production requires a PostgreSQL database, a Vercel Blob store, and Better Auth configuration. Set `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and `BLOB_READ_WRITE_TOKEN`. Configure `DIRECT_URL` when migrations need a non-pooled database connection. Google sign-in requires both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, plus the correct OAuth callback URI. The study assistant requires `GEMINI_API_KEY`. Set `ZOHRA_RECOGNITION_REVIEWER_IDS` to comma-separated Better Auth user IDs only for accounts authorized to review recognition requests.

Keep production secrets in the hosting provider's secret/environment settings. Never commit `.env.local` or real credentials. The checked-in `.env.example` contains placeholders.

## Vercel release sequence

1. Set the Vercel project root to `zohra-prjct/` when importing the repository.
2. Use pnpm and the documented build command `pnpm vercel-build` (Prisma client generation followed by `next build`).
3. Add the production variables above in Vercel and set the Better Auth URLs to the production origin.
4. Before directing traffic to a release that changes the schema, apply committed migrations against the intended production database from the application directory using `pnpm prisma migrate deploy`. This command is not part of `vercel-build`.
5. Deploy, then review build and runtime logs. Confirm sign-in, a basic authenticated page, private file upload/read/delete, and (when enabled) AI and OAuth behavior in the deployed environment.

The detailed Vercel checklist is in [`zohra-prjct/VERCEL_SETUP.md`](../zohra-prjct/VERCEL_SETUP.md).

## Database and storage operations

- Commit schema changes and their Prisma migration together. Use `pnpm prisma migrate dev --name <name>` for local development and `pnpm prisma migrate deploy` for an already-built deployment environment.
- Take and verify PostgreSQL backups through the chosen database provider. Restore procedures depend on that provider and should be documented by the deployment operator.
- Uploaded files are stored in Vercel Blob, separately from PostgreSQL metadata. Back up or retain storage according to the operator's requirements and the Blob provider's capabilities.
- User account deletion attempts to delete that user's Blobs before deleting the database user. A Blob deletion failure prevents account-row deletion and returns an error.
- Do not manually remove rows or blobs without considering references and ownership. Use the app's deletion flow for ordinary resource/account deletion.

## Troubleshooting

| Symptom | Checks |
| --- | --- |
| Prisma runtime initialization fails | Confirm `DATABASE_URL` is present and reachable from the runtime; verify migrations are applied. |
| Migration command cannot connect | Confirm `DIRECT_URL` points to the correct direct connection, if required by the provider. |
| Upload authorization fails | Check `BLOB_READ_WRITE_TOKEN`, Blob store association, user session, and that the pending resource has not expired/changed. |
| File opens fail | Confirm the resource belongs to the signed-in user, Blob token is valid, and the object still exists. |
| Extracted text is absent | Check resource type and extraction status. Scanned PDFs are not OCR'd; extraction may have failed independently of upload. |
| Google sign-in is unavailable | Set both Google OAuth credentials and register the exact `/api/auth/callback/google` redirect URI. |
| Study assistant errors | Configure `GEMINI_API_KEY`; inspect server logs and provider availability. |

## Operational boundaries

The repository does not define a formal service-level objective, incident contact, retention schedule, backup schedule, or disaster-recovery target. Operators should set these based on their hosting, data, and organizational requirements before production use.
