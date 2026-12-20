# Zohra project handoff for Claude

This document describes the checked-out workspace so another coding assistant can understand its purpose, structure, implemented behavior, setup, and known gaps before making changes. It is an inventory and orientation note, not a claim that every path has been runtime-tested.

## 1. Workspace layout and identity

- The workspace root is `D:\Minorproject`.
- The actual web application is nested in `zohra-prjct/`. Run package-manager and Next.js commands from that directory, not the workspace root.
- The product implemented by the app is **Zohra**, a personal academic/project-resource workspace. It has private resource uploads, a course hierarchy (academic year → semester → subject → chapter), text extraction for several document formats, tasks/calendar, preferences, recognition review, and Gemini-backed study chat.
- The public marketing site inside the app still brands itself as **Atlas** and advertises a wider generic/team workspace. Treat those pages as marketing presentation/mockups, not reliable proof that those features exist in the authenticated product.
- The root `README.md` is a brief Zohra overview and points to the nested app. `PROJECT_PLAN.md` is a long product/release plan, but parts of its “current state” are stale relative to code now present (for example, tasks, calendar, preferences, study organization, and AI chat have since been implemented). Use it as a backlog/intent document, then verify behavior against source.
- `docs/` exists at the root but contains no files.
- `zohra-prjct/.agents/skills/` contains bundled Prisma agent reference material (CLI, Prisma Client, database setup, Postgres, migration/upgrade, and compute topics). These are supporting vendor docs rather than Zohra runtime code.

## 2. What the product currently implements

### Accounts and app access

- Better Auth is configured with a Prisma/PostgreSQL adapter.
- Email/password registration and sign-in are enabled. Password length is 8–128 characters; email verification is explicitly **not required** in the current `lib/auth.ts` configuration.
- Google OAuth is enabled only if both `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are configured. `/api/auth/providers` exposes whether that integration is configured.
- Authenticated routes sit under the `(app)` route group and use a server-side session guard in `(app)/layout.tsx`; unauthenticated users are redirected to `/`.
- Auth screens are `/login` and `/sign-up`. Better Auth’s catch-all handler is `/api/auth/[...all]`.

### Personal resource library and uploads

- A signed-in user can upload resources to private Vercel Blob storage. The application stores metadata and ownership in PostgreSQL.
- `POST /api/resources` validates metadata, a SHA-256 checksum, supported extension/MIME type, and a 100 MiB maximum. It rejects duplicate checksums within the same user’s library (409). It creates a pending DB record and Blob pathname tied to the user and a UUID.
- `POST /api/resources/upload` uses Vercel Blob’s client-upload flow. It verifies the session, verifies that the pending resource belongs to that user and that its pathname matches, limits content type and size, then marks the uploaded record ready and schedules processing.
- Supported extensions include PDF, DOC/DOCX, PPT/PPTX, TXT, Markdown, JPEG/PNG, and MP4/MOV/AVI/MKV/WEBM. The server MIME allowlist is in `lib/resource-validation.ts`. The client and server contracts should be checked together whenever the list changes.
- `/resources` is the library UI. It loads the current user’s resources and the study hierarchy, displays course organization and processing state, and supports actions such as retrying processing and deleting resources. `/resources/[resourceId]` is the resource detail UI. `/upload` is the upload and initial organization flow.
- Resource deletion checks ownership, deletes the private Blob object, then deletes the DB row. Authenticated `/api/resources/[resourceId]/file` serves private file access with ownership checking. `/text` returns extracted text to the owning user.
- The resource record has independent upload, text-extraction, and organization status fields. These should not be conflated: an uploaded file can be `READY` while its text extraction failed or its academic location needs review.

### Text extraction and course organization

- `lib/pdf-text-extraction.ts` retrieves a private PDF from Blob and uses PDF.js’s legacy Node build to extract selectable text, per-page text, page count, and status. Stored text is capped at 500,000 characters. Scanned/image-only PDFs do not receive OCR; they can produce a `NO_TEXT` result.
- `lib/study-library.ts` coordinates processing and course matching. It also extracts UTF-8 text from TXT/Markdown and reads Word DOCX and PowerPoint PPTX XML from their ZIP containers. It puts size caps on expanded Office XML. Extracted text is normalized and capped.
- Automatic organization compares file names and extracted text to each user’s academic year, semester, subject, chapter, and aliases. It only auto-assigns a level when matching is sufficiently unambiguous; otherwise it leaves a note and marks the resource `NEEDS_REVIEW`.
- `/resources/courses` manages the user’s course hierarchy. `/api/study-structure` reads and creates years/semesters/subjects/chapters; `/api/study-structure/[kind]/[id]` edits/deletes owned nodes. Aliases help organization match alternate course names.
- `/api/resources/organize-batch` explicitly assigns one or more ready resources to a year/semester/subject/optional chapter and tags within a transaction. `/api/resources/[resourceId]/organization` supports changing a resource’s organization. `/api/resources/[resourceId]/process` retries the combined organization/extraction workflow; `/extract` is a PDF-specific extraction route.
- `awaitingOrganizationInput` lets the upload flow ask for explicit course details before automatic organization. Batch organization preserves the selected location while extracting text.

### Tasks and calendar

- A per-user `Task` model exists. It has title, notes, optional date-only due date, nullable completion timestamp, and timestamps. It does **not** have the priority/status/recurrence/team fields proposed in parts of `PROJECT_PLAN.md`.
- `/tasks` is a functional personal task list; `/calendar` is a monthly calendar with a selected-day task agenda. The two screens load and mutate the same authenticated task API.
- `GET/POST /api/tasks` list and create tasks. `PATCH/DELETE /api/tasks/[taskId]` update completion/title/notes/due date or remove an owned task. Inputs are validated and all DB lookups are scoped by user.
- `lib/task-utils.ts` holds task serialization, date-only conversion/validation, and a browser event used to refresh task counts. `hooks/use-tasks.ts` shares task data/state. `components/task-row.tsx` is a reusable task row.

### Preferences and account lifecycle

- `/settings` has appearance/theme, notification, focus-mode, profile navigation, and account deletion controls. Theme is handled by `next-themes`; email notification and focus settings are stored through `/api/preferences`.
- `UserPreference` currently stores `emailNotifications` and `focusMode`. The existence of a setting does not imply that email delivery or a broader focus-mode behavior is implemented.
- `/profile` shows the signed-in user and links to their app content and recognition status.
- `POST /api/account/delete` deletes a user’s Blob objects first, then deletes the user row (DB cascades remove related rows). It returns an error if Blob deletion fails and does not then delete the DB account.

### AI study chat

- The app contains `/zohra-ai` and a large `components/ui/ai-chat.tsx` chat interface. The AI provider is Google Gemini via `@google/genai`, not Claude.
- `POST /api/ai/chat` requires authentication and `GEMINI_API_KEY`, validates message count/length, sends up to 24 context messages, and tries two configured model names with fallback behavior. It has a student-oriented system instruction and returns a generated reply. The endpoint can persist new messages when given a conversation ID.
- `/api/ai/conversations` lists and creates a saved conversation; `/api/ai/conversations/[conversationId]` gets/updates/deletes the signed-in user’s conversation. The Prisma schema stores messages by position and cascades them on conversation deletion.
- The feature is a general AI chat. Do not assume it has retrieval over uploaded resources: the inspected chat handler sends conversation text to Gemini and does not inject the user’s library or extracted documents as retrieval context.

### Recognition workflow

- Users can create a recognition request and see/cancel pending requests. The user endpoint enforces a 90-day wait after a decline and handles pending/already-approved conflicts.
- `/admin/recognition` is protected by reviewer user IDs in `ZOHRA_RECOGNITION_REVIEWER_IDS`. The admin API lists up to 200 requests and adds basic resource/task counts. Admin patch actions approve, decline, or revoke requests.
- `components/recognition/request-card.tsx` and `reviewer-queue.tsx` render applicant/reviewer flows.

### Public marketing and app shell

- Public routes: `/`, `/about`, `/pricing`. The landing page composes marketing sections under `app/(marketing)/_components/`.
- Marketing components include hero, navigation, problem/solution sections, social proof, product showcase, feature cards, interactive “experience” mockup, pricing, FAQ, final CTA, footer, and Atlas decorative constellation. These sections contain mock UI and copy about Notes, Projects, teams, sync, AI, calendar, and other features that do not all correspond to the built Zohra app. Pricing and testimonials/metrics should be treated as placeholders unless independently verified.
- `components/app-shell.tsx` implements the authenticated navigation/sidebar, responsive shell, task/resource/recognition counts, theme toggle, user menu, and quick actions. The source labels global search, messages, and notifications as coming soon; check other links for the same status before claiming them.
- `app/globals.css` contains the Tailwind v4 theme, global styling, and animation utilities. `components/ui/` contains reusable shadcn/Base UI primitives (buttons, cards, forms, menus, sheets, tables, charts, skeletons, toast/sonner, tabs, toggles, etc.). They are UI building blocks, not features by themselves.

## 3. Route map

### Browser pages

| URL | Purpose |
| --- | --- |
| `/` | Public landing page; the marketing version is Atlas-branded. |
| `/about`, `/pricing` | Public marketing pages. |
| `/login`, `/sign-up` | Better Auth account screens. |
| `/dashboard` | Authenticated summary and recent activity/resource overview. |
| `/resources` | Resource library. |
| `/resources/courses` | Course/year/semester/subject/chapter structure editor. |
| `/resources/[resourceId]` | Individual resource details. |
| `/upload` | Multi-file upload and initial course organization. |
| `/tasks` | Personal task list. |
| `/calendar` | Monthly calendar/task agenda. |
| `/profile`, `/settings` | Profile and preferences/account controls. |
| `/zohra-ai` | AI chat surface. |
| `/admin/recognition` | Reviewer-only recognition queue. |

### Server API families

| Endpoint family | Main operations |
| --- | --- |
| `/api/auth/[...all]` | Better Auth endpoints. |
| `/api/auth/providers` | Reports whether Google OAuth env config is present. |
| `/api/resources` | GET current user’s resources; POST validated resource metadata/pending row. |
| `/api/resources/upload` | Vercel Blob upload authorization and completion callback. |
| `/api/resources/organize-batch` | Assign a group of ready owned resources to course location/tags. |
| `/api/resources/[resourceId]` | DELETE owned resource and Blob. |
| `/api/resources/[resourceId]/file` | Authenticated private-file response. |
| `/api/resources/[resourceId]/text` | Authenticated extracted-text response. |
| `/api/resources/[resourceId]/extract` | Start/retry PDF text extraction. |
| `/api/resources/[resourceId]/process` | Start/retry resource extraction and organization. |
| `/api/resources/[resourceId]/organization` | Update course location/organization. |
| `/api/study-structure` | GET hierarchy; POST hierarchy node. |
| `/api/study-structure/[kind]/[id]` | PATCH/DELETE an owned hierarchy node. |
| `/api/tasks`, `/api/tasks/[taskId]` | User-scoped task list/create/update/delete. |
| `/api/preferences` | GET/PATCH saved per-user preferences. |
| `/api/account/delete` | Delete owned files, then delete account and cascaded records. |
| `/api/ai/chat` | Gemini-backed authenticated chat; optionally appends to conversation. |
| `/api/ai/conversations`, `/api/ai/conversations/[conversationId]` | List/create/read/update/delete saved conversations, scoped to owner. |
| `/api/recognition-request`, `/api/recognition-request/[requestId]` | Check/create/cancel a user’s recognition request. |
| `/api/admin/recognition-requests`, `/api/admin/recognition-requests/[requestId]` | Reviewer-only queue and request decisions. |

## 4. Data model

Prisma schema: `prisma/schema.prisma`, PostgreSQL datasource, generated Prisma client output to `lib/generated/prisma`.

- **User**: Better Auth identity and relations to all user-owned product data.
- **Session, Account, Verification**: Better Auth persistence.
- **Resource**: owner, original file name, MIME/extension/byte size/checksum/private storage path, upload status, text-extraction status/text/page count/error, course-organization status/note, tags, course IDs, and timestamps. Unique `(userId, checksum)` prevents a user adding the same checksum twice; `storageKey` is globally unique.
- **StudyYear → Semester → Subject → Chapter**: user-owned academic hierarchy. Names are unique within a parent; aliases support matching. Deleting a parent cascades to children, while resource pointers become null (`SetNull`).
- **Task**: owner, title, notes, optional date-only due date, completion timestamp, timestamps.
- **UserPreference**: unique user, notification and focus-mode booleans.
- **RecognitionRequest**: applicant, status, reviewer, timestamps.
- **AIConversation → AIMessage**: owner/title/timestamps and role/content/position messages; unique position within conversation.
- Enums define resource processing, extraction, organization, recognition, and AI role states.

Migration history, in order: Better Auth tables; resources; resource checksum uniqueness; PDF extraction fields; task/preferences; course hierarchy; upload organization state; recognition requests; AI conversations/messages. SQL lives under `prisma/migrations/`; `migration_lock.toml` identifies PostgreSQL.

## 5. Important implementation modules

- `lib/auth.ts`: Better Auth server configuration.
- `lib/auth-client.ts`: browser auth client.
- `lib/auth-provider-config.ts`: Google OAuth environment presence helper.
- `lib/prisma.ts`: singleton Prisma client over `@prisma/adapter-pg`, configured from `DATABASE_URL`.
- `lib/resource-validation.ts`: file-type and 100 MiB validation shared by routes/UI.
- `lib/pdf-text-extraction.ts`: PDF.js retrieval/extraction/storage helpers.
- `lib/study-library.ts`: document text extraction and academic-structure matching/processing.
- `lib/study-structure.ts`: hierarchy kinds, name/alias validation and normalization.
- `lib/task-utils.ts`: task dates/serialization and task refresh event.
- `lib/ai-conversations.ts`: message validation, limits, title creation, role mapping.
- `lib/recognition-admin.ts`: reviewer allowlist check.
- `lib/utils.ts`: common class-name merge helper (`cn`).
- `hooks/use-tasks.ts`, `hooks/use-mobile.ts`: task data/event helper and responsive breakpoint hook.
- `components/app-shell.tsx`: authenticated layout/navigation.
- `components/task-row.tsx`, `components/resources/text-document-preview.tsx`, `components/recognition/*`: feature-level components.
- `components/theme-provider.tsx`: next-themes wrapper.
- `components/ui/*`: reusable low-level controls; inspect before replacing to preserve design-system patterns.

## 6. Toolchain, commands, and configuration

- Next.js `16.2.11`, React `19.2.4`, TypeScript 5, Tailwind CSS 4, pnpm, Prisma 7, PostgreSQL, Better Auth, Vercel Blob, PDF.js, Google GenAI SDK.
- `package.json` scripts from `zohra-prjct/`: `pnpm dev`, `pnpm build` (runs `prisma generate && next build`), `pnpm vercel-build` (same), `pnpm start`, `pnpm lint`, `pnpm prisma generate`, `pnpm prisma migrate dev --name ...`, `pnpm prisma migrate deploy`, `pnpm prisma studio`. `postinstall` also runs Prisma generation.
- `prisma.config.ts` loads dotenv and points migrations at `prisma/migrations`; Prisma CLI datasource URL is `DIRECT_URL`. Runtime adapter uses `DATABASE_URL`.
- `.env.example` lists placeholders for database URLs, Better Auth URL/secret, Blob token, Gemini key, optional Google OAuth, and optional recognition reviewers. `.env.local` is present locally and ignored by Git; do not print or paste its values into a prompt. The local file currently exposes variable names `DATABASE_URL` and `GEMINI_API_KEY` only; actual values intentionally omitted here.
- `next.config.ts` externalizes `pdfjs-dist` for server runtime so its Node worker resolves correctly.
- `components.json`, `postcss.config.mjs`, `eslint.config.mjs`, `tsconfig.json`, `pnpm-workspace.yaml`, and `skills-lock.json` are framework/tool configuration. `pnpm-lock.yaml` pins dependency resolution and should be changed through pnpm.
- Vercel deployment guide says to set project root to `zohra-prjct`, use `pnpm vercel-build`, configure DB/auth/Blob env, add Google OAuth callback if enabled, and apply committed migrations with `pnpm prisma migrate deploy`. README’s full setup guide is the more detailed starting point.

## 7. File/folder inventory

### Workspace root

- `README.md`: repo landing description and links into the app.
- `PROJECT_PLAN.md`: extensive proposed release scope, risk list, phases, and backlog. It flags inaccurate marketing, upload contract consistency, account/resource cleanup, auth/deployment, dashboard truthfulness, settings behavior, testing, task and resource workflows. Treat as planning rather than an exact current inventory.
- `CLAUDE_PROJECT_HANDOFF.md`: this handoff document.
- `zohra-prjct/`: app source and setup.
- `docs/`: currently empty.

### `zohra-prjct/app/`

- `layout.tsx`, `globals.css`, `manifest.json`, `icon.png`, `favicon.ico`: global metadata/layout/theme/PWA and browser identity.
- `(marketing)/page.tsx`, `about/page.tsx`, `pricing/page.tsx`: public entry/about/pricing routes.
- `(marketing)/_components/`: `navbar`, `hero`, `problem-section`, `solution-section`, `social-proof`, `product-showcase`, `core-features`, `experience-atlas`, `atlas-constellation`, `why-atlas`, `pricing-section`, `faq-section`, `final-cta`, and `footer`. Several are illustrative Atlas marketing components.
- `(auth)/login/page.tsx`, `(auth)/sign-up/page.tsx`: auth forms.
- `(app)/layout.tsx`: server-side auth gate and app shell.
- `(app)/dashboard/page.tsx`, `resources/page.tsx`, `resources/[resourceId]/page.tsx`, `resources/courses/page.tsx`, `upload/page.tsx`: overview, resource library/detail/course hierarchy, and uploads.
- `(app)/tasks/page.tsx`, `(app)/calendar/page.tsx`: persistent task list and calendar.
- `(app)/profile/page.tsx`, `(app)/settings/page.tsx`: signed-in profile and preferences/account operations.
- `(app)/zohra-ai/page.tsx`: AI-chat route wrapper.
- `(app)/admin/recognition/page.tsx`: reviewer-gated recognition interface.
- `api/`: API routes listed in the route map above.
- `schemas/auth.ts`: auth form schema/validation.

### `zohra-prjct/components/`

- `app-shell.tsx`: primary authenticated navigation/shell.
- `task-row.tsx`: task row.
- `theme-provider.tsx`: theme context/provider.
- `resources/text-document-preview.tsx`: extracted document text rendering.
- `recognition/request-card.tsx`, `recognition/reviewer-queue.tsx`: recognition UI.
- `ui/`: `ai-chat`, `avatar`, `badge`, `breadcrumb`, `button`, `card`, `chart`, `checkbox`, `darkToggle`, `drawer`, `dropdown-menu`, `field`, `input`, `label`, `select`, `separator`, `sheet`, `skeleton`, `sonner`, `spinner`, `table`, `tabs`, `toast`, `toggle`, `toggle-group`, `tooltip`.

### `zohra-prjct/lib/`, `hooks/`, `prisma/`, `public/`

- `lib/` contains the auth client/server, auth provider helper, Prisma client, AI conversation helpers, file validation, PDF extraction, course hierarchy validation, combined extraction/organization logic, task utilities, recognition reviewer helper, and generic class utility described above.
- `hooks/` contains `use-mobile.ts` and `use-tasks.ts`.
- `prisma/` contains the schema, migration lock, and nine SQL migration directories listed in the data model section.
- `public/` contains `Logo.svg`, `icon-512.png`, `web-app-manifest-192x192.png`, and `zohra-showcase.mp4` (the last is currently marked deleted in Git status; see workspace state below).

### Other project files

- `.env.example`: safe placeholder configuration names; never substitute real credentials.
- `.gitignore`: ignores env files except `.env.example`, Next build output, generated Prisma client, dependencies, build and TypeScript artifacts.
- `README.md`: detailed app setup, routes, commands, architecture notes.
- `VERCEL_SETUP.md`: production deployment checklist.
- `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`: package metadata, pinned dependency graph, workspace configuration.
- `prisma.config.ts`, `next.config.ts`, `tsconfig.json`, `eslint.config.mjs`, `postcss.config.mjs`, `components.json`, `skills-lock.json`: build, tooling, styling and skill metadata.

## 8. Known gaps, contradictions, and cautions for future work

1. **Marketing and product mismatch:** Atlas marketing describes broad Notes/Projects/team/sync/search features and uses fake product mockups. Zohra itself is the implementation identity. Do not use marketing copy as a feature specification.
2. **Placeholder marketing claims:** social proof, statistics, pricing tiers, waitlists, testimonials, and some public links appear aspirational/placeholder. Confirm them before treating as factual.
3. **Sidebar placeholders:** the app shell explicitly marks search, messages, and notifications as coming soon. Other shell links may be decorative or incomplete.
4. **Resource type agreement:** upload UI, validation, Blob MIME allowlist, previews, and copy need a single consistent supported-file contract. Video extensions exist in validation, but inspect file-preview behavior and UI before promising playback.
5. **AI context limits:** Zohra AI uses Gemini, and current chat code does not retrieve or attach uploaded library content. Avoid claiming document-grounded answers unless that is added.
6. **Roadmap staleness:** `PROJECT_PLAN.md` describes many features as missing that now have code. Update the plan after code inspection if using it to prioritize work.
7. **No dedicated test script is present in `package.json` or README.** Lint/build commands exist. Do not assume feature behavior is covered by automated tests.
8. **External services are required:** a usable environment needs PostgreSQL, Better Auth secret/base URL, private Vercel Blob token for uploads/file processing, and Gemini API key for AI. Google OAuth is optional. Migrations must be applied separately in production.
9. **Storage/account deletion spans services:** account deletion intentionally removes Blob files before DB cascade. If either system partially fails, inspect current state and avoid falsely reporting complete deletion.
10. **Extraction is not OCR:** selectable PDF text is supported; scanned PDF images are not OCRed. DOCX/PPTX extraction is basic XML text extraction, not a full-fidelity document renderer.

## 9. Current working-tree state at handoff

At the time of review, `git status --short` showed:

- Deleted tracked `Zohra showcase.mp4` at the workspace root.
- Deleted tracked `zohra-prjct/public/zohra-showcase.mp4`.
- Untracked root `.pnpm-store/` directory.

These changes predate this handoff work and were not changed. Check Git status before editing, committing, or restoring files. The nested app also has local generated/build/dependency material such as `.next/`, `node_modules/`, and `.agents/`; do not treat generated output or dependencies as canonical source. `.env.local` is ignored and its values are private.

## 10. Suggested first steps for an incoming coding assistant

1. Start in `zohra-prjct/` and read `README.md`, `PROJECT_PLAN.md`, `prisma/schema.prisma`, and the relevant route/component before proposing changes.
2. Check `git status` first and preserve the existing user changes listed above.
3. Treat the source code and migrations as implementation truth; use `PROJECT_PLAN.md` as a partially stale backlog.
4. Keep all resource, task, conversation, and hierarchy database operations scoped to the signed-in user.
5. Never reveal `.env.local` values or include them in generated docs/prompts.
6. When changing upload behavior, update the client picker, `lib/resource-validation.ts`, Blob `allowedContentTypes`, metadata behavior, previews, and docs together.
7. When changing Prisma schema, add a migration and ensure Prisma client generation runs from the app root.

---

**One-sentence summary:** Zohra is a Next.js/TypeScript/PostgreSQL academic workspace with Better Auth, private Vercel Blob resources, text extraction and academic course organization, personal tasks/calendar, preferences, recognition review, and a Gemini chat feature; its Atlas marketing site and roadmap contain claims/placeholders that must not be confused with shipped behavior.
