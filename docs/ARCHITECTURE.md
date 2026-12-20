# Architecture

## Stack and layout

- Next.js App Router, React, and TypeScript provide server-rendered pages and route handlers.
- Better Auth manages email/password sessions and optional Google OAuth.
- Prisma 7 with PostgreSQL stores accounts and application data. The schema is in `zohra-prjct/prisma/schema.prisma`; migrations are in `zohra-prjct/prisma/migrations/`.
- Vercel Blob stores uploaded files. Resource records contain metadata and a private storage key, not the file bytes.
- PDF.js extracts PDF text. The study-library processor also reads text from plain text, Markdown, DOCX, and PPTX.
- Google Gemini powers the study assistant.

The application is in `zohra-prjct/`. Marketing, auth, authenticated app, focus-mode, API, shared UI, hooks, and library code live under `app/`, `components/`, `hooks/`, and `lib/` respectively.

## System context

```mermaid
flowchart LR
    User[Student / reviewer] -->|HTTPS browser requests| Web[Next.js app on Vercel]
    Web --> Auth[Better Auth]
    Auth --> DB[(PostgreSQL via Prisma)]
    Web --> DB
    Web -->|private object operations| Blob[Vercel Blob]
    Web -->|chat + selected extracted text| Gemini[Google Gemini API]
    Web -->|Google OAuth when configured| Google[Google Identity]
    Blob -->|uploaded file bytes| Web
```

Vercel hosts the application and Blob storage integration. PostgreSQL and Gemini are external services. Google OAuth is optional. The app sends selected extracted document text to Gemini only when the user attaches those resources to a chat.

## Application components

```mermaid
flowchart TB
    Browser[Browser UI]
    subgraph Next[Next.js application]
        Pages[App Router pages]
        API[Route handlers]
        Auth[Better Auth session checks]
        Domain[lib: validation, processing, task and AI helpers]
        Prisma[Prisma client]
    end
    DB[(PostgreSQL)]
    Blob[Vercel Blob]
    PDF[PDF.js + Office/text parsers]
    LLM[Gemini API]
    Browser --> Pages
    Browser --> API
    Pages --> Auth
    API --> Auth
    API --> Domain
    Domain --> Prisma --> DB
    Domain --> Blob
    Domain --> PDF
    Domain --> LLM
```

## Request and access boundaries

Authenticated pages use the `(app)` layout and server-side session checks. API handlers resolve the current session and scope user-owned reads and writes to the signed-in user. Recognition review additionally checks the reviewer allowlist. Private resource files are streamed through an authenticated API route after checking ownership; clients should not treat a storage key as public access.

## Main data relationships

- A `User` owns resources, study years, semesters, subjects, chapters, tasks, preferences, recognition requests, AI conversations, and rate-limit records.
- Study structure is a hierarchy: `StudyYear → Semester → Subject → Chapter`. Resources may be assigned at each level; deleting a study node clears the corresponding optional resource relation.
- A `Resource` belongs to one user, has a unique storage key, and tracks upload, text extraction, and organization states independently. A per-user checksum uniqueness constraint supports duplicate detection.
- A user owns tasks and AI conversations. Conversation messages have an ordered position and cascade with their conversation.
- Better Auth sessions, accounts, and verifications are persisted through the same database.

See the Prisma schema for field-level definitions and the migrations for the deployed schema history.

## Resource lifecycle

```mermaid
sequenceDiagram
    actor User
    participant UI as Browser upload UI
    participant API as Next.js route handlers
    participant DB as PostgreSQL
    participant Blob as Vercel Blob
    participant Processor as study-library processor
    User->>UI: Select file and course details
    UI->>API: POST /api/resources (metadata + SHA-256)
    API->>DB: Create PENDING resource owned by user
    API-->>UI: Resource ID and storage key
    UI->>API: POST /api/resources/upload (Blob client protocol)
    API->>DB: Verify session, owner, pending status, pathname
    API-->>UI: Short-lived authorized upload response
    UI->>Blob: Upload file bytes
    Blob-->>API: Upload completion callback
    API->>DB: Mark resource READY
    API->>Processor: Schedule processing with after()
    Processor->>Blob: Read private file
    Processor->>DB: Save extraction and organization states
```

1. `POST /api/resources` validates metadata and checksum and creates a pending resource row and user-scoped storage key.
2. `POST /api/resources/upload` authorizes a Vercel Blob client upload for that pending row, enforcing the supported MIME list and 100 MiB maximum. On completion, the upload is marked ready and processing is started.
3. The processor extracts supported text, stores bounded extracted text and status, and attempts course matching using names and aliases. Ambiguous matches are marked for review.
4. Authenticated file and text routes return only data belonging to the current user. Resource deletion removes the Blob and then the database row.

Storage, extraction, and organization outcomes are distinct: an uploaded file can remain available even when extraction fails or course matching needs review.

Processing is scheduled with Next.js `after()` after the Blob completion callback. There is no durable job queue in this repository; operators should account for host execution limits and failed processing can be retried through the resource processing endpoints.

## Study assistant data flow

```mermaid
sequenceDiagram
    actor User
    participant UI as Zohra AI page
    participant API as POST /api/ai/chat
    participant DB as PostgreSQL
    participant Gemini as Google Gemini
    User->>UI: Send prompt and optional resource IDs
    UI->>API: Authenticated streaming request
    API->>DB: Validate conversation and owned selected resources
    DB-->>API: Recent messages and selected extracted text
    API->>Gemini: Bounded conversation + selected document context
    loop Response stream
        Gemini-->>API: Text or task tool call
        API-->>UI: NDJSON delta / task / completion events
    end
    opt Gemini requests task creation
        API->>DB: Create tasks for signed-in user
    end
```

The chat handler validates conversation input, loads saved conversation context when requested, verifies ownership of any selected document IDs, and sends bounded chat/document context to Gemini. The assistant can invoke a server-side task creation tool, which creates tasks for the current user. Conversation persistence is handled by the conversation endpoints and optional chat persistence. Do not assume the assistant receives every library document; only explicitly selected documents are included.

The chat response is streamed as newline-delimited JSON events (`delta`, `tasks`, `done`, or `error`), not as a single JSON response. The request handler also applies configured rate limits and falls back between configured model names when appropriate.

## Configuration and generated code

`DATABASE_URL` is used by the runtime Prisma PostgreSQL adapter. `DIRECT_URL`, when present, is used by Prisma CLI configuration for migrations; otherwise it falls back to `DATABASE_URL`. The Prisma client is generated into `lib/generated/prisma` and should not be edited by hand or committed.

See [Operations](OPERATIONS.md) for required runtime configuration and deployment sequence.
