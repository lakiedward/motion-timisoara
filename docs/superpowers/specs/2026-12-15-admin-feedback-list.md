# Admin list of parent feedback

Status: implemented in `codex/feat-admin-feedback-list` (pair PR of the feedback spec #510, PR 1 = migration 00173).

## Problem

00173 lets the admin read one offer's feedback (`list_offer_feedback`) and hide or delete an answer, but support
usually starts from a parent's complaint or a low score, not from an offer id. The spec says "Admin sees
everything for support"; there was no way to find an answer across offers.

## Decision

- `public.admin_feedback_answers(p_query, p_offer_kind, p_hidden_only, p_max_score, p_before, p_before_id, p_limit)`
  (migration 00174), ADMIN only (`private.caller_is_active_admin()`), read only, SECURITY DEFINER.
  - Newest first, keyset paging on `(created_at, id)`, page size 25 (capped at 100).
  - Filters: offer kind, hidden only, maximum score. Search (case-insensitive, literal substring) over offer
    title, club name, parent name and parent email. The email is matched but never returned.
  - Returns the answer, the offer (kind, id, title), the club (id, name), the parent (id, name) and who hid
    the answer (`hidden_by_name`).
- Moderation reuses the 00173 RPCs: `set_feedback_answer_hidden` and `admin_delete_feedback_answer`. They
  already check the role on the server and write `feedback_answer.hide/unhide/delete` to the admin audit log
  with `{offer_kind, offer_id, round_id}` and no answer text.
- Screen `/admin/feedback` ("Păreri", after "Prezență" in the admin menu):
  - Filters: Tabere și cursuri / Tabere / Cursuri; Toate notele / Note 1–2 / Doar ascunse; search with a
    300 ms pause.
  - A row shows the score, offer, "Ascunsă" badge, parent, kind or course round, date and a one-line preview.
    Tapping it opens the full answers, links to the offer, club and parent, who hid it, and the actions
    "Ascunde" / "Afișează din nou" and "Șterge" (confirmation with "Renunță").
- "Jurnal" labels: Părere ascunsă, Părere afișată din nou, Părere ștearsă; entity "Părere".

## Not in scope

- Bulk actions, export, averages per club (the organizer view in PR 2/3 of #510 shows averages per offer).
- Any change to who can answer, see or hide (owned by the feedback PRs).

## Release

The screen needs 00173 and 00174 live. The feedback feature is published as a whole after all #510 PRs, with
one migration card for the owner; until then the page shows its error state on master.

## Tests

- SQL: `pwsh -NoProfile -File supabase/tests/admin-feedback-list/run.ps1` (replays every migration).
- Vitest: `src/api/feedback/admin-feedback.test.ts`, `src/features/admin/feedback/AdminFeedbackPage.test.tsx`,
  audit labels in `AdminAuditPage.test.tsx`, admin menu in `PortalLayout.admin.test.tsx`.
