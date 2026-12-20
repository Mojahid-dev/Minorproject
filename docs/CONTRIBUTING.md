# Contributing

## Development setup

Use the setup and environment instructions in [`zohra-prjct/README.md`](../zohra-prjct/README.md). Run commands from `zohra-prjct/`, where `package.json` and the lockfile are located.

## Change workflow

1. Inspect the relevant App Router page/route handler, shared component, library helper, and Prisma model before changing behavior.
2. Keep authentication and user ownership checks on server-side operations. Do not rely on client-side filtering for access control.
3. For schema changes, update `prisma/schema.prisma` and add a migration. Do not edit generated Prisma client output.
4. Keep file validation consistent between UI, server validation, and Blob upload authorization. Avoid logging secrets, session tokens, or user document contents.
5. Update this documentation and the application README when changing routes, environment variables, supported files, limits, or deployment steps.
6. Run relevant checks before proposing the change. Available package scripts include `pnpm lint` and `pnpm build`. The repository currently has no dedicated automated test script.

## Repository conventions

- TypeScript and the existing Next.js App Router structure are used throughout.
- Shared data processing and validation belong in `lib/` when multiple routes or UI flows need the same rule.
- Keep database access on the server and scope records to the authenticated user.
- Preserve existing unrelated workspace changes when editing files.
