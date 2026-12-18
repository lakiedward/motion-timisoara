# Moti organizer inventory at 8698d99d

Scope: coach and approved club, web. This slice is an internal library only.
The export-level index is [parity.json](../supabase/functions/mcp/parity.json)
(entries use src/api/file#export, with tools or exclusion). Its 283 entries cover
more than offers. Keep its file exclusions intact: Moti attachments do not add
public MCP upload tools. The parity test validates the mapping, not behavior.
The organizer import scan outside that index also finds public reads in camps.ts
and public.ts, sport and FX lookups, registration, child, administrator and type
imports. None grants additional write authority.

## Screen and operation matrix

Test codes refer to operations.test.ts for each role. C = synthetic create,
edit, delete. T = title-only and changed deposit. F = synthetic camp PDF,
gallery add/move and refusal. R = stale, foreign, invalid or forbidden.
Pending means no adapter or no behavioral test as indicated. MCP names are
grouped by shared suffix. All writes still require caller RLS and server confirmation.

| Screen or API | Actions in Motion | MCP | Internal adapter and remaining tests |
|---|---|---|---|
| CoachCoursesPage, ClubCoursesPage, CourseFormPage, ClubCourseFormPage | List, inspect, create, edit, publish, hide, delete | list_courses, get_course, create_course, update_course, set_course_active, delete_course | readOffers, save_course, set_course_active, delete_course. C/R. Active enrollment locks sport, venue, currency and rate. Activation needs cover. Test toggle, RLS and history refusal in SQL. |
| course-packages, course-occurrences | Replace packages, regenerate weekly sessions | set_course_packages, create_course, update_course | set_course_packages, schedule on save. C generates slots. Test four-package cap, validity and preservation of attended sessions. |
| CoachActivitiesPage, ClubActivitiesPage, ActivityFormPage | One-day list, inspect, create, edit, publish, hide, delete | list_activities, get_activity, create_activity, update_activity, set_activity_active, delete_activity | readOffers, save_activity, set_activity_active, delete_activity. C. Same enrollment locks. Test invalid time, history and activation. |
| CampsListPage, CampFormPage | List, inspect, create, edit dates, capacity, venue, requirements, child/adult tariffs, cash and deposit, text, delete | list_camps, get_camp, save_camp, delete_camp | readOffers, save_camp, delete_camp. C/T/R. Public on create, no active toggle. Current age tariffs required for title shortcut. Legacy single-price conversion needs explicit review. Check history refusal. |
| CampFormPage templates | List, save, delete templates, reuse details without participants | list_camp_templates, save_camp_template, delete_camp_template | Pending. Reuse must exclude identifiers, enrollment data and files. |
| CampInvitations, CampEnrolledPage | Search, invite, withdraw, accept, decline, view team and enrollments | search_coaches, invite_camp_coach, remove_camp_coach, respond_camp_invitation, get_camp, list_camp_enrollments | Pending. Invited coach cannot act as owner. Keep rosters local. |
| All three forms, camp-rules-file | Add, replace, remove document. Camp also supports text | Text only in save_camp | set_rules_file, remove_rules_file. F. PDF only, 10 MiB. Other site formats pending. Test course/activity buckets, replacement and cleanup. |
| All three forms, photo-gallery, offer-hero, camp-photos | Set cover, list, add, caption, reorder, remove gallery photo | set_offer_hero_photo, list_photos, add_gallery_photo_from_url, set_gallery_photo_caption, move_gallery_photo, delete_gallery_photo, create_photo_upload_link | Selected cover on create or separate set_offer_hero_photo. add_gallery_photo, caption/move/delete by offer and photo. C/F/R. readOffers detail includes gallery. Authenticated UI integration pending. 12 photos, 60 chars, JPEG/PNG/WebP 8 MiB. No model URL. |
| CoachAttendancePage, ClubAttendancePage | Course sessions, roster, single/bulk attendance, activity roster and marks, entrance code and rotation | list_sessions, get_session_roster, record_attendance, get_activity_roster, record_activity_attendance, get_entrance_code, rotate_entrance_code | Pending. No attendance through an offer write. Test roster isolation and role-specific rotation. |
| coach-announcements, club | Course list, create, pin, unpin, delete. Club audience list, create, edit, activate, deactivate, delete | list/create/delete_course_announcement(s), set_course_announcement_pinned, list/create/update/delete_club_announcement(s), set_club_announcement_active | Pending. Attachments site only. Test audience, role and consent. |
| coach, club, sports, bnr-rate | Select/create/edit/deactivate location, sport lookup, currency rate, roster selection | list_locations, create_location, update_location, set_location_active, list_sports, get_bnr_rate, list_club_coaches | Separate lookups pending. No location delete in Moti. Club coach required for new courses and activities. |
| cash-payments, card-payments-month | List, confirm full cash or camp installments, inspect monthly card payments | list_cash_payments, confirm_cash_payment, confirm_camp_installment, get_card_payments_month | Excluded from pilot. R rejects payment. No Stripe. |
| OfferFeedbackPage, OrganizerFeedbackPage, ratings, live-location | Summary, read, mark seen, hide or restore feedback, ratings and live tracking | See exclusions in parity registry | Pending. No sharing participant or tracking data with model. |
| CompetitionsListPage, CompetitionFormPage, CompetitionPodiumPage | List, inspect, create, edit, delete, hero, routes/GPX, categories, route photos and ordering, team search/invite/remove/respond, podium candidates/save/publish, registration and cash | Competition operations excluded from MCP v1 | Planned in the competition backlog below. Registration is participant-side. No competition or cash dispatch. |

## Internal contract

Import operations.ts in supabase/functions/_shared/moti-agent. The model may
suggest partial fields. Resolve identities and ambiguous names in trusted UI,
then call prepareOperation(ctx, {tool,args}) with complete data for one proposal.
operationCatalog(role) describes validated proposals, not model permissions.
readOffers(ctx, kind, id?) is local server data, never a model prompt.
Show the complete normalized draft alongside summary and effects.
Every save requires args.intent (create forbids id, update requires an id UUID). Save uses MCP fields and heroFileId on creation. Edit uses id, no file. For
camp edit send complete details and prices or just id and title. Omit rules to
preserve, explicit empty/null clears. PDF and media use uppercase kind and id,
fileId for new bytes, consent true for gallery, photoId for existing pictures.

OperationContext extends verified MCP ToolContext with resolveFile and verifyClaim. Execution fails closed unless verifyClaim validates the server claim for confirmationId, userId, clubId, version and tool. Use the
session client, explicit clubPending=false for approved clubs and no delegated
role. The resolver must bind selection to user, active account, purpose and
target, including separate gallery consent. Reject absent selection. Keep the
same bytes until execution. MIME and signature checks are not a malware scan.

Only the execution service may call executeOperation(ctx, prepared, confirmationId)
after a durable single-use claim. It must own expiry, cancellation, limits, retries
and reconciliation. The UUID alone proves nothing. Re-read after success.
The snapshot comparison cannot lock multiple statements. A lost response or
failure after insertion, activation or file replacement needs reconciliation
before another write. No browser, real storage, production or billing proof here.

## Private selection contract

Use selectFile only from authenticated UI intake. The server derives userId
(the profile accountId), role and clubId from the verified session. Use a fresh
bindFiles(ctx, store) for prepare and confirm. Only the server-issued fileId
goes into heroFileId for creation or fileId for a separate media operation.
The result includes sha256 and expiresAt (Unix milliseconds, 15 minute staging
lifetime). Discard the ticket and prepare again on replacement or account change.

PrivateStore must insert immutable metadata and bytes without overwrite, scope
reads to the session and delete expired staging data. Keep bytes, paths, metadata
and tickets out of model requests. The store is injected and simulated in tests.
An existing destination must pass the ownership check twice, at intake and when
resolving the operation. For creation there is no offer ID yet. Only a cover may
target a new offer of the selected type. The confirmation version binds the
ticket and bytes to the full normalized proposal. After creation, use the saved
offer ID and separate confirmations for gallery photos (explicit consent) and
rules PDF. The handler must enforce the shorter of the claim and file lifetimes,
return cached results on retries and atomically deny a second execution.

## Competition backlog for Moti

Competitions remain in scope independently of the public MCP v1 exclusion.
Use the caller session and the same paths as src/api/competition. No competition
dispatch is enabled here.

1. List and inspect owned competitions, routes, categories and team membership.
   Verify COACH ownership and approved CLUB membership separately. Public reads
   and invited coach access do not grant organizer writes.
2. Mirror createConcurs, updateConcurs and stergeConcurs with explicit intent,
   target, version and impact preview. Recheck dependencies before deletion.
   Add hero replacement and removal after private selection is available.
3. Add route and category CRUD with validateCompetitionCategory, then GPX
   and route photo add, reorder and removal. Bind each child to its parent,
   implement a distinct GPX validator and refuse cross-route substitutions.
4. Separate organizer search, invite and removal from the invited coach's own
   invitation list and response. Limit personal data to authorized UI views.
5. Separate podium management, candidate selection and saving a place from
   category publication. Preview public effects and reconfirm stale results.
6. Keep participant registration separate from organizer tools. Track cash
   listing and confirmation separately pending explicit authorization.
   Require parity fixtures for both roles, denied foreign and pending accounts,
   stale versions, concurrent replay and isolated SQL before enabling each group.
