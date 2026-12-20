# User guide

Zohra gives each signed-in user a private workspace for study resources, course structure, tasks, and study chat.

## Create an account and sign in

Create an account with an email address and password at `/sign-up`, then sign in at `/login`. Google sign-in is shown only when the operator configures both Google OAuth credentials. A signed-in session is required for the workspace pages.

## Organize study resources

1. Add academic years, semesters, subjects, and optional chapters in **Resources → Courses** (`/resources/courses`). Aliases can help match alternate names found in filenames and document text.
2. Upload files from `/upload`. The current server limit is 100 MiB per file. Supported types are PDF, DOC/DOCX, PPT/PPTX, TXT, Markdown, JPEG/PNG, and MP4/MOV/AVI/MKV/WEBM. The server validates both file metadata and upload authorization. Adding the same file twice to one account is rejected by checksum.
3. Review the resource library at `/resources`. A resource's upload state, text extraction state, and course organization state are separate. If automatic organization is uncertain, assign its course location yourself or review it later.
4. Open a resource to view its details, access the original file, and inspect any extracted text. Text extraction supports PDF, DOCX, PPTX, TXT, and Markdown processing in the current implementation; images and video are stored without text extraction. PDF scans without selectable text do not receive OCR.
5. Delete a resource from its library controls. Deletion removes its private stored file and database record.

## Tasks and calendar

Use `/tasks` to create, edit, complete, and delete personal tasks. Due dates are optional. `/calendar` shows tasks by month and selected day. These are personal tasks, without shared or team assignments.

## Study assistant

Open `/zohra-ai` to chat with the study assistant. You can attach up to three of your own documents when their extracted text is available. The service sends chat context and selected document text to Google Gemini. The assistant can also create tasks through its task tool. Chat requires a configured Gemini API key.

## Profile, preferences, and account deletion

`/profile` shows account details. `/settings` contains appearance and saved preferences. Email notification and focus preferences are stored, but a preference toggle alone does not imply that notification delivery or additional focus-mode behavior is active.

Account deletion is available in settings. It removes the user's stored Blob files and account data; if file deletion fails, the account deletion request returns an error. This operation cannot be undone.

## Recognition requests

The recognition request UI is available to signed-in users. Review decisions are limited to accounts explicitly listed by the operator in `ZOHRA_RECOGNITION_REVIEWER_IDS`; see [Operations](OPERATIONS.md).
