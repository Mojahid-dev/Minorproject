# Security

## Current protections

- Workspace pages and application data APIs require Better Auth sessions.
- User resources, tasks, preferences, study structure, and conversations are queried in the current user's scope.
- Private resource files are served through an authenticated owner-checked route; storage tokens remain server-side.
- Upload metadata is validated server-side, file sizes and MIME types are limited, and duplicate checks are scoped per user.
- Reviewer APIs apply an explicit user-ID allowlist.

These controls describe the current code structure and do not replace a security audit or production configuration review.

## Deployment practices

- Store credentials in the deployment platform's secret manager and rotate exposed credentials. Never commit populated environment files.
- Use HTTPS origins and correct OAuth callback URLs in production.
- Limit `ZOHRA_RECOGNITION_REVIEWER_IDS` to designated reviewers.
- Keep dependencies and the deployment platform maintained. Review logs so secrets and private document content are not exposed.
- Treat uploaded file names, content types, document contents, and AI output as untrusted input.

## Reporting a vulnerability

Do not publish credentials, personal data, or exploit details in a public issue. Contact the repository owner or maintainers through the private reporting channel configured for this repository. No private security contact is currently specified in the checked-in project documentation; repository operators should add one before inviting external security reports.
