# API reference

All routes below are implemented by Next.js route handlers under `zohra-prjct/app/api/`. Unless indicated otherwise, endpoints require a signed-in session. User-owned records are scoped to that session. JSON routes use JSON request and response bodies; errors generally use `{ "error": "..." }`.

This is a route inventory, not a stable versioned public API. Confirm exact fields and validation limits in the named route handler before building external clients.

## Authentication and account

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| Better Auth methods | `/api/auth/[...all]` | Auth flow | Sign-up, sign-in, session, and OAuth handlers provided by Better Auth. |
| GET | `/api/auth/providers` | Public | Reports whether optional OAuth providers are configured. |
| POST | `/api/account/delete` | Signed in | Deletes the current account and its stored resource files. |
| GET, PATCH | `/api/preferences` | Signed in | Read or update saved user preferences. |

## Resources and study structure

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET, POST | `/api/resources` | Signed in | List the current user's resources; create a pending upload record. |
| POST | `/api/resources/upload` | Signed in | Authorize/finalize a Vercel Blob client upload. |
| DELETE | `/api/resources/[resourceId]` | Signed in, owner | Delete a resource and its private Blob object. |
| GET | `/api/resources/[resourceId]/file` | Signed in, owner | Stream the private original file. |
| GET | `/api/resources/[resourceId]/text` | Signed in, owner | Read extracted-text metadata/content. |
| POST | `/api/resources/[resourceId]/extract` | Signed in, owner | Retry PDF text extraction. |
| POST | `/api/resources/[resourceId]/process` | Signed in, owner | Retry resource processing and organization. |
| PATCH | `/api/resources/[resourceId]/organization` | Signed in, owner | Change a resource's course organization. |
| POST | `/api/resources/organize-batch` | Signed in | Assign multiple owned resources to a course location. |
| GET, POST | `/api/study-structure` | Signed in | Read or create study hierarchy nodes. |
| PATCH, DELETE | `/api/study-structure/[kind]/[id]` | Signed in, owner | Edit or delete a study hierarchy node. |

Resource upload creation expects validated metadata and a SHA-256 checksum; the upload authorization route expects the pending resource identity and upload data used by the client upload flow. The supported file list and 100 MiB limit are defined in `lib/resource-validation.ts`.

## Tasks

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET, POST | `/api/tasks` | Signed in | List or create the current user's tasks. |
| PATCH, DELETE | `/api/tasks/[taskId]` | Signed in, owner | Update or delete a task. |

Task dates use date-only values; see `lib/task-utils.ts` for serialization and validation.

## AI conversations

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| POST | `/api/ai/chat` | Signed in | Stream a chat response from Gemini; selected owned documents may be included as context, and the assistant may create tasks. |
| GET, POST | `/api/ai/conversations` | Signed in | List or create the current user's saved conversations. |
| GET, PATCH, DELETE | `/api/ai/conversations/[conversationId]` | Signed in, owner | Read, update, or delete an owned conversation. |

Chat requires `GEMINI_API_KEY`. Input and context limits are maintained in `lib/ai-conversations.ts` and `lib/document-context.ts`.

### Chat request and response

The handler accepts a JSON body containing `messages` (an array of `{ "role": "user" | "assistant", "content": "..." }`). The array must end with a user message. Optional properties are `conversationId` (continues and persists to an owned conversation), `resourceIds` (up to three owned resources with ready extracted text), and `today` (a valid `YYYY-MM-DD` date used for date-aware task creation). Messages are validated in `lib/ai-conversations.ts`; attached resource IDs are validated and checked for ownership. Confirm route validation in `app/api/ai/chat/route.ts` before integrating a client.

The successful response uses `application/x-ndjson`: each line is a JSON event. Event types include `delta` with generated text, `tasks` with tasks created through a tool call, `done` with selected document source metadata, and `error` with a user-safe message. Clients should parse one JSON object per line and handle stream termination without assuming all event types appear.

## Recognition

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| GET, POST | `/api/recognition-request` | Signed in | Read the latest request and eligibility, or submit a recognition request. |
| DELETE | `/api/recognition-request/[requestId]` | Signed in, owner | Cancel an owned pending request. |
| GET | `/api/admin/recognition-requests` | Signed-in reviewer | List the reviewer queue. |
| PATCH | `/api/admin/recognition-requests/[requestId]` | Signed-in reviewer | Approve, decline, or revoke a request. |

Reviewer access is controlled by `ZOHRA_RECOGNITION_REVIEWER_IDS`. See the route handlers for exact request actions and status codes.
