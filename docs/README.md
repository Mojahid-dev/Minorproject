# Zohra documentation

Zohra is a Next.js application for personal study resources, course organization, tasks, and study assistance. This directory documents how to use and maintain the application.

## Guides

- [User guide](USER_GUIDE.md): account setup and the main app workflows.
- [Architecture](ARCHITECTURE.md): application structure, data model, and processing flows.
- [Data model](DATA_MODEL.md): entities, relationships, ownership, and lifecycle states.
- [API reference](API.md): application HTTP endpoints and access requirements.
- [Operations](OPERATIONS.md): deployment, migrations, configuration, and troubleshooting.
- [Release checklist](RELEASE_CHECKLIST.md): pre-release, deployment, and rollback steps.
- [Contributing](CONTRIBUTING.md): development conventions and change workflow.
- [Security](SECURITY.md): security model and vulnerability reporting.
- [Architecture decisions](DECISIONS.md): recorded implementation choices and their tradeoffs.
- [Changelog](../CHANGELOG.md): project release notes.

## Start here

- To install and run locally, follow [`zohra-prjct/README.md`](../zohra-prjct/README.md).
- To deploy to Vercel, see [`zohra-prjct/VERCEL_SETUP.md`](../zohra-prjct/VERCEL_SETUP.md) and [Operations](OPERATIONS.md).
- To understand current feature scope and release work, see [`PROJECT_PLAN.md`](../PROJECT_PLAN.md). It is a planning document; verify implementation details against source code and this architecture guide.

The application README and source code are authoritative for commands and behavior. Keep this documentation updated when routes, environment variables, data models, or deployment requirements change. No privacy policy, terms of service, support contact, or data-retention promise is included here because those require operator and legal details that are not defined in the repository.

## Diagrams

Architecture and request-flow diagrams use Mermaid in [Architecture](ARCHITECTURE.md). GitHub renders these diagrams in Markdown. Keep diagram source in the Markdown files so it can be reviewed and versioned with code.
