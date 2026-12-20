# Release checklist

Use this checklist for a production release. Adapt it to the operator's hosting and incident procedures.

## Before release

- [ ] Review the change and its migration; confirm backward compatibility or release ordering.
- [ ] Update README/docs for changed routes, configuration, behavior, limits, or operator actions.
- [ ] Check whether the change adds an environment variable, external service, or secret rotation requirement.
- [ ] Run the relevant local checks from `zohra-prjct/` (`pnpm lint`, `pnpm build`, and any applicable manual verification).
- [ ] Confirm production environment variables and service credentials are configured for the deployment target.
- [ ] Confirm database backup/recovery procedures are current before a risky schema/data change.
- [ ] If auth or ownership changed, verify access boundaries for both the owner and a different signed-in account.

## Deploy

- [ ] Apply migrations with `pnpm prisma migrate deploy` in the intended production environment when required.
- [ ] Deploy the application with `pnpm vercel-build` configured in Vercel.
- [ ] Review build output and runtime logs for errors, secrets, or unexpected user data.

## Smoke verification

- [ ] Public landing page loads.
- [ ] Sign-in and sign-out work.
- [ ] Authenticated dashboard and resource list load for a signed-in account.
- [ ] Upload, private file access, processing status, and deletion work when Blob is configured.
- [ ] Tasks and course organization load and mutate correctly.
- [ ] Study assistant works when Gemini is enabled; otherwise its unavailable state is clear.
- [ ] Google OAuth works when enabled and reviewer-only routes remain restricted.

## Rollback / recovery

- [ ] Roll back application deployment if runtime errors require it.
- [ ] Do not assume database schema rollback is safe or automatic. Follow the migration's documented recovery strategy.
- [ ] Restore database/storage only through the configured provider procedures and record the incident/action.
- [ ] Check that old and new application versions can coexist with the current database schema before reverting traffic.
