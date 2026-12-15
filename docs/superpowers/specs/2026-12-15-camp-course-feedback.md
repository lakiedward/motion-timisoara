# Parent feedback for camps and courses

Status: accepted by the owner on 2026-12-15 with all recommendations (see
"Owner decisions"). Implementation follows the delivery plan, one PR at a time.
Requested by Titi on 2026-12-15.

## Goal

Organizers learn what went well and what to improve:

- **Camps:** after the camp ends, the parent fills a short form ("ce a fost
  bine, ce ai schimba").
- **Courses:** a recurring prompt in support of parents and instructors ("ce ai
  schimba în bine la acest curs, cum am putea adăuga valoare").

## Recommendation in one line

Version 1 is **private feedback for the organizer**, from parents with a real
enrollment, prompted in the app and by push, with no public stars and no
moderation queue. Public ratings are a later, separate decision.

## Who can answer

- A parent account with an `ACTIVE` enrollment (child or adult participant) in
  that camp or course. Checked on the server, not in the screen.
- One answer per parent per camp edition; one answer per parent per course per
  round (see "When"). Several enrolled children give one answer, not one per
  child.
- Coaches, clubs and admins cannot answer.

## When

- **Camp:** the prompt opens the day after `period_end` (Europe/Bucharest) and
  stays open 14 days.
- **Course:** a round opens after the parent's 6th attended session, then every
  3 months while the enrollment stays active; each round stays open 14 days.
  No prompt in the first weeks, when the parent has nothing to judge yet.
- A dismissed prompt ("Nu acum") does not return in the same round.

## Questions (mobile, under one minute)

Camp:
1. "Cât de mulțumit ești de tabără?" 1–5 (faces or stars, required).
2. "Ce a fost cel mai bine?" short text, optional, 500 characters.
3. "Ce ai schimba?" short text, optional, 500 characters.
4. "Ai recomanda tabăra unui prieten?" Da / Nu / Nu știu (optional).

Course:
1. "Cum merge cursul pentru copilul tău?" 1–5 (required).
2. "Ce ai schimba în bine la acest curs?" optional, 500 characters.
3. "Cum am putea adăuga mai multă valoare (pentru tine sau pentru antrenor)?"
   optional, 500 characters.

Same screen for both, one section at 390 × 844 with the send button visible,
per `ui-mobil-compact.md`. A short note under the text fields: "Nu scrie
numele copilului sau date despre sănătate."

## Who sees the answers

| Option | Who sees | Pros | Cons |
|---|---|---|---|
| **Private for the organizer** (recommended) | Club owner or coach who owns the offer, plus the coaches assigned to it | Honest feedback, no moderation, no GDPR exposure of minors | No public social proof |
| Public notes on the offer page | Everyone | Marketing value | Needs moderation, appeal process, fake-review rules, risk of identifying children |
| Private text + public average only | Organizer sees text; public sees average after ≥ 5 answers | Some social proof | Still needs rules for low-volume and disputes |

- Recommended: private in version 1. The organizer sees each answer with the
  parent's name (so they can follow up), the date, the score and the text, plus
  the average per edition or per round.
- Assigned coaches (course `coach_id`, camp coaches) see the answers for their
  own offer. Admin sees everything for support.
- Parents see only their own answers.

## Notifications

- Push to the parent (existing outbox, Android and web) when a round opens:
  "Cum a fost tabăra {nume}? Spune-ne în 1 minut." One push per round, no
  reminder in version 1.
- An in-app card in the parent's "Anunțuri" / home until answered, dismissed or
  closed.
- Organizer: a badge with new answers in the panel; no email in version 1.
- Email to parents: not in version 1 (needs a transactional template and an
  opt-out; the only transactional email path, `send-subscription-emails`, is
  unused since subscriptions were turned off on 2026-12-14).

## Moderation

- Private feedback has no public moderation queue.
- Text limits, rate limit (one answer per round, enforced by a unique key) and
  trimming on the server.
- The organizer can hide an answer from his own list (soft hide); admin can
  delete abuse on request.
- If public notes are chosen later, moderation, a right of reply and a policy
  page become required first.

## GDPR and minors

- Feedback belongs to the parent account, not to the child. No child id is
  stored on the answer; the enrollment link proves eligibility only.
- The form tells the parent not to write the child's name or health data. The
  organizer must not quote answers publicly without the parent's consent.
- Retention: answers are kept 24 months, then deleted by a scheduled cleanup.
  Deleting the parent account deletes the answers (`ON DELETE CASCADE`).
- Purpose stated in the privacy policy: "îmbunătățirea serviciilor
  organizatorului". The policy text update is part of the release.

## Data model (version 1)

- `feedback_rounds`: one round per parent and offer: id, offer kind
  (`CAMP` | `COURSE`), camp id or course id, parent profile id, round number,
  opens_at, closes_at, dismissed_at. Created by a daily job (camp end, course
  cadence). Rounds are per parent because the course cadence starts at each
  parent's own 6th attended session (implemented in 00173, PR #523).
- `feedback_answers`: id, round id, parent profile id, score 1–5, text fields,
  would_recommend, created_at, hidden_at. One answer per round; the answer's
  parent must be the round's parent.
- Organizer screens read through `list_offer_feedback`, which leaves out
  hidden answers by default. The table SELECT policy hides them from assigned
  coaches too; only the parent, the owner and admin read hidden answers.
- RLS: insert only through an RPC that checks enrollment and the open window;
  select for the parent (own), the offer's owner (coach or club owner), the
  assigned coaches, and admin. No update by the parent after sending in
  version 1.
- UUID keys, `timestamptz`, explicit cascades, isolated SQL tests for each
  reader.

## Version 1 scope

In: camp form after the end, course rounds, private organizer list per offer
with averages, push + in-app card, retention job.

Out: public stars, email, reminders, export, AI summaries, per-question
customisation by the organizer, MCP tools.

## Delivery plan (3 PRs)

| # | PR | Notes |
|---|---|---|
| 1 | Database: tables, RPCs, RLS, round job, retention, SQL tests | Migration by Dana after the owner's card |
| 2 | Parent side: in-app card, form, push event | Clip after approval |
| 3 | Organizer side: "Păreri" list per camp and course, badge | Clip after approval |

## Owner decisions (2026-12-15, all recommendations accepted)

1. Private for the organizer in version 1, no public notes. Recommended: yes.
2. The organizer sees the parent's name next to the answer (not anonymous).
   Recommended: yes, so they can follow up.
3. Course cadence: after 6 sessions, then every 3 months. Recommended.
4. Push only, no email in version 1. Recommended: yes.
5. Retention 24 months. Recommended.

Accepted on 2026-12-15: private feedback for the organizer; the organizer sees
the parent's name; camps open the day after the end for 14 days; courses open
after 6 attended sessions, then every 3 months; push and in-app card only, no
email; answers are kept 24 months.
