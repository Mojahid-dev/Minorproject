# ADR 0003: Extract bounded text during resource processing

- Status: Accepted in current implementation
- Date: Not recorded

## Context

Users need readable document text for resource review, course organization, and optional study-chat context. Arbitrarily large or compressed document contents create reliability and resource risks.

## Decision

Extract selectable text from PDFs and text from DOCX, PPTX, TXT, and Markdown files. Bound stored text to 500,000 characters and Office XML expansion to configured per-file and aggregate limits. Treat extraction state separately from upload availability and course organization. Do not perform OCR on image-only PDFs.

## Alternatives considered

- OCR and broad format conversion are not part of the current pipeline.

## Consequences

- Scanned PDFs can be stored but may have no extracted text.
- File processing failures do not necessarily invalidate a successfully stored file.
- Limits and supported formats must stay aligned across validation, processing, UI, and documentation.
