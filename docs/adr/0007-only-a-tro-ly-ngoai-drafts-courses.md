# 0007. Only a Trợ lý ngoài drafts courses; the in-house assistant no longer does

Date: 2026-12-29 · Status: accepted · Supersedes ADR 0002 on who proposes and where drafting starts

## Context

Soạn cùng trợ lý (ADR 0002) could be driven by the in-house model, from the chat or the new course page,
or by a Trợ lý ngoài over MCP (ADR 0004). The in-house path was already hidden in the app, while its
worker, prompts, chat cards and uploads were still kept and tested.

## Decision

Remove the in-house path from both repositories. A course is drafted only by a Trợ lý ngoài, which starts
the session itself; the app has no button, chat attachment or endpoint that starts one.

What stays as ADR 0002 and ADR 0004 set it: one step at a time, Chốt bước by the author on the page, "Đề
xuất lại", "Dừng", no lesson content, no publishing, assigning or sharing.

## Considered options

- Keep it hidden behind its flag: dead code that every change to the editor has to carry.
- Remove drafting altogether: authors with a Trợ lý ngoài would lose a flow they use.

## Consequences

- Users without a Trợ lý ngoài write courses by hand.
- Sessions of the former in-house assistant are answered as missing. Their courses open as ordinary
  drafts, without the line the assistant wrote under each lesson. Its chat messages stay as plain text.
- No table or column is dropped, so old data stays readable and the change can be undone.
- Source files uploaded for the in-house assistant and never used are no longer cleaned up by themselves.
