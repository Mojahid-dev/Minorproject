# Data model

The database schema is defined by [`zohra-prjct/prisma/schema.prisma`](../zohra-prjct/prisma/schema.prisma). This guide summarizes ownership and relationships; the Prisma schema and committed migrations are authoritative.

## Entity relationship diagram

```mermaid
erDiagram
    User ||--o{ Session : has
    User ||--o{ Account : has
    User ||--o{ Resource : owns
    User ||--o{ StudyYear : owns
    StudyYear ||--o{ Semester : contains
    Semester ||--o{ Subject : contains
    Subject ||--o{ Chapter : contains
    StudyYear o|--o{ Resource : classifies
    Semester o|--o{ Resource : classifies
    Subject o|--o{ Resource : classifies
    Chapter o|--o{ Resource : classifies
    User ||--o{ Task : owns
    User ||--o| UserPreference : configures
    User ||--o{ RecognitionRequest : submits
    User ||--o{ AIConversation : owns
    AIConversation ||--o{ AIMessage : contains
    User ||--o{ RateLimit : limited_by

    User {
        string id PK
        string email UK
        string name
    }
    Resource {
        string id PK
        string userId FK
        string storageKey UK
        string checksum
        enum status
        enum textExtractionStatus
        enum organizationStatus
    }
    StudyYear {
        string id PK
        string userId FK
        string label
        string[] aliases
    }
    Semester {
        string id PK
        string studyYearId FK
        string name
    }
    Subject {
        string id PK
        string semesterId FK
        string name
    }
    Chapter {
        string id PK
        string subjectId FK
        string name
    }
    Task {
        string id PK
        string userId FK
        string title
        date dueDate
        datetime completedAt
    }
    UserPreference {
        string id PK
        string userId FK
        boolean emailNotifications
        boolean focusMode
    }
    RecognitionRequest {
        string id PK
        string userId FK
        enum status
        string reviewerId
    }
    AIConversation {
        string id PK
        string userId FK
        string title
    }
    AIMessage {
        string id PK
        string conversationId FK
        enum role
        int position
    }
    RateLimit {
        string id PK
        string userId FK
        string bucket
        datetime windowStart
    }
```

The `Resource` may hold nullable links at each study level so users can assign a year, semester, subject, and optional chapter. Referential integrity between those nullable links and their parent hierarchy is enforced by application logic; do not assume the database schema itself guarantees every selected node belongs to the same hierarchy.

## Ownership and deletion

- User-owned data is indexed by `userId`; API handlers must include the authenticated user's ID in ownership-sensitive lookups and writes.
- Deleting a user cascades through relational user data in PostgreSQL. Account deletion separately deletes the user's Blob objects first; if Blob deletion fails, the user row is retained.
- Deleting a study node cascades to its child study nodes. Resource links to a deleted study node are set to null.
- Deleting a conversation cascades to its messages.
- Resource file bytes are not stored in PostgreSQL. They live in Blob under a unique `storageKey`.

## Resource lifecycle fields

Resource processing uses three independent state fields:

| Concern | Field | States |
| --- | --- | --- |
| Upload / resource availability | `status` | `PENDING`, `PROCESSING`, `READY`, `FAILED` |
| Text extraction | `textExtractionStatus` | `NOT_STARTED`, `EXTRACTING`, `EXTRACTED`, `NO_TEXT`, `FAILED`, `NOT_APPLICABLE` |
| Course classification | `organizationStatus` | `PENDING`, `PROCESSING`, `ORGANIZED`, `NEEDS_REVIEW`, `FAILED` |

For example, a file can be `READY`, have extraction status `NO_TEXT`, and organization status `NEEDS_REVIEW`. Preserve this separation in API responses and user-facing UI.

## Constraints and indexes

- User emails are unique.
- Study-year labels are unique within a user. Semester names are unique within a year, subject names within a semester, and chapter names within a subject.
- Resource checksums are unique per user when present; `storageKey` is globally unique.
- AI message positions are unique within a conversation.
- Rate-limit buckets are unique per user and time window.
- Task and resource lookup indexes support common per-user views.

Always make schema changes through Prisma migrations; do not edit deployed databases manually as part of normal development.
