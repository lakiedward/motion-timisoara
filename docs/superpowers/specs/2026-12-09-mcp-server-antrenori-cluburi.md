# MCP server for coaches and clubs

Date: 2026-12-09. Owner: Bianca Backend Motion. Requested by Laki through Mihai Motion.

## Goal

A coach or a club connects an AI assistant (Claude, ChatGPT or any MCP client) to their Motion account and creates, changes and deletes everything they own without opening the website. The assistant acts exactly as the signed-in person: same data, same rules, same limits.

## Decisions

1. **One Edge Function, `supabase/functions/mcp`**, Streamable HTTP, served at `https://<ref>.supabase.co/functions/v1/mcp`. It uses the official MCP TypeScript SDK v2 (`npm:@modelcontextprotocol/server@2.4.0`, `createMcpHandler`). The SDK serves the 2026-07-28 protocol and falls back to stateless serving for 2025-era clients, so Claude, ChatGPT and MCP Inspector all work. `mcp-lite` was considered: smaller, but a third-party framework with fewer clients tested against it. The function is stateless; sampling and server-initiated messages are not used.
2. **Auth is Supabase Auth's OAuth 2.1 server** (beta, all plans). The user signs in with their Motion account on our consent page, approves the assistant, and the assistant receives an ordinary Supabase access token (JWT, `role: authenticated`, plus a `client_id` claim) and a refresh token. PKCE is mandatory; dynamic client registration lets any MCP client register itself.
3. **Every tool runs as the caller.** The function builds a Supabase client with the caller's bearer token and the anon key. It never uses the service role. Existing RLS, triggers (subscription limits, shared-location guard, FK restrictions) and Edge Functions decide what is allowed. Where the site goes through an Edge Function or RPC (`record-attendance`, `mark-cash-paid`, `bnr-rate`, `save_camp_offer`, `save_course_packages`, `save_camp_template`, `set_club_head_coach`, `raspunde_invitatie_tabara`, `get_cash_payments` …), the tool calls the same one with the same token. No authorization logic is added next to RLS.
4. **Only COACH and CLUB.** Each request reads the live profile through `my_profile()` with the caller's token: disabled or deleted accounts, PARENT and ADMIN get one clear Romanian refusal and no tools. The consent page shows the same refusal before approval, but the server is the enforcement point.
5. **Parity with the site.** Tool behavior mirrors the `src/api` functions used by coach and club screens. Logic that lives only in the browser is ported once and covered by a parity test (see "Ported logic").
6. **Money in integer bani**, Romanian error texts, English tool names in `snake_case`. Database errors go through `lib/errors.ts` `fromDb`: Romanian messages raised by our triggers and RPCs (club pending approval, shared location, subscription limits) pass through unchanged; raw Postgres texts become a short Romanian message with a stable `code`.

## What works today (verified 2026-12-09)

- Local CLI 2.122.1 (the repo's pinned version) serves the OAuth server with `[auth.oauth_server] enabled = true`. Local discovery at `/auth/v1/.well-known/oauth-authorization-server` and `/auth/v1/.well-known/openid-configuration` returns `registration_endpoint` (`/auth/v1/oauth/clients/register`), PKCE `S256` and `ES256` signing keys.
- The product project already signs JWTs with ES256 (`/auth/v1/.well-known/jwks.json`), so tokens can be verified locally in the function with `auth.getClaims()`.
- On the product project the OAuth server is **not enabled** (`/.well-known/oauth-authorization-server/auth/v1` answers 404). Enabling it is a live step below.
- Not possible: custom OAuth scopes (Supabase supports only `openid email profile phone`). Access is all-or-nothing for the account; a read-only connection does not exist in v1.
- The Supabase guide uses `@supabase/server`'s `withSupabase({ auth: 'user' })`; we verify with `getClaims()` from the existing `supabase-js` instead, so no new auth dependency. Protected-resource metadata is served by the function itself.

## Architecture

```
assistant ──POST /functions/v1/mcp (Bearer JWT)──► mcp function
   │                                              ├─ getClaims(token) → sub, client_id
   │ 401 + WWW-Authenticate                       ├─ my_profile() → role COACH | CLUB, enabled
   │   resource_metadata=…/mcp/.well-known/…      ├─ my_club() for CLUB
   ▼                                              └─ tools → PostgREST / RPC / Edge Functions (same JWT)
/auth/v1/oauth/authorize ──► motionromania.ro/oauth/consent?authorization_id=…
   (sign-in if needed, approve / deny) ──► redirect back to the assistant with ?code
```

- `verify_jwt = false` for `mcp` in `config.toml`: the gateway would otherwise reject the unauthenticated discovery request. The function verifies every other request itself.
- `GET /functions/v1/mcp/.well-known/oauth-protected-resource` (and `/mcp/oauth-protected-resource`) returns `{ resource, authorization_servers: ["<SUPABASE_URL>/auth/v1"], bearer_methods_supported: ["header"], resource_name: "Motion România", resource_documentation: "<site>/ajutor/asistent-ai" }`. Every 401 carries `WWW-Authenticate: Bearer resource_metadata="<that URL>"`, with `error="invalid_token"` only when a token was sent. A valid token of a PARENT, ADMIN or disabled account gets 403 `access_denied` with the Romanian refusal.
- Tokens without a `client_id` claim (a normal app session) are refused: the MCP is only for connected assistants, and the action log stays meaningful.
- Files: `mcp/index.ts` (entry), `mcp/server.ts` (HTTP, auth, CORS, metadata), `mcp/context.ts` (caller, role, club), `mcp/tools/*.ts` grouped by area, `mcp/lib/*.ts` (errors, hero upload, occurrences port, rate limit), `mcp/parity.json` (registry).

## Consent page (UI for Ilinca)

- Route `/oauth/consent` in the app (web build; the native app never opens it). Supabase setting `authorization_url_path = "/oauth/consent"`.
- Signed out: go to `/login` and return to `/oauth/consent?authorization_id=…` after sign-in.
- Data: typed functions in `src/api/oauth-consent.ts` (written by Bianca): `getOAuthRequest(id)` returns either `{ kind: 'consent', authorizationId, clientName, clientHost, redirectHost, email, role, allowed }` or `{ kind: 'redirect', url }`; `approveOAuthRequest(id)` (re-checks the role) and `denyOAuthRequest(id)` return the redirect URL. Errors are `OAuthConsentError` with a Romanian message and `invalid` for expired or unknown requests.
- Screen: assistant name and website host, the signed-in email, one sentence of what it can do („poate vedea și modifica tot ce ține de contul tău de antrenor/club: cursuri, tabere, locații, anunțuri, prezență”), buttons „Permite accesul” and „Refuz”.
- PARENT/ADMIN: show „Asistenții AI se pot conecta doar la conturi de antrenor sau club.” and only „Înapoi” (which denies).
- States: loading, invalid or expired request (with link to the home page), error with retry. Compact at 375×812.

## Tools

Legend: R read, W write, D destructive or irreversible (`destructiveHint: true`, the assistant asks before calling). All writes have `readOnlyHint: false`; reads have `readOnlyHint: true`. Role column: C coach, K club.

### Account and reference data
| Tool | Does | Existing path | Kind | Role |
|---|---|---|---|---|
| `get_my_account` | Role, name, club, Stripe Connect state with a link to the site; says the organizer account is free (subscription state dropped on 2026-12-14) | `my_profile`, `my_club`, `coach_profiles` / `clubs` | R | C K |
| `list_sports` | Sports and ids | `sports` select | R | C K |
| `get_bnr_rate` | Today's EUR rate in millionths | EF `bnr-rate` | R | C K |

### Locations
| `list_locations` | `scope=mine`: own locations (club: the club's). `scope=selectable`: every active location the course, activity or camp form offers (RLS decides, same as the site) | `getMyLocations` / `getClubLocations`, `getSelectableLocations` / `getClubSelectableLocations` | R | C K |
|---|---|---|---|---|
| `create_location` | New location | `createLocation` / `createClubLocation` | W | C K |
| `update_location` | Change a location | `updateLocation` / `updateClubLocation` (shared-location guard applies) | W | C K |
| `set_location_active` | Activate or deactivate | `setLocationActive` / `setClubLocationActive` | D | C K |
| `delete_location` | Delete an unused location | RPC `delete_unused_location` (migration 00159: locks the row, refuses when a camp or competition uses it, then deletes, in one transaction) + `locations_delete` RLS policy + course/activity FK + shared guard; the site has no delete button, only deactivate. Required by the brief's acceptance check | D | C K |

### Courses
| `list_courses` | Own courses (club: all club courses) | `getMyCourses` / `getClubCourses` | R | C K |
|---|---|---|---|---|
| `get_course` | Course, program, packages, enrollment count | `getCourseById`, `getCoursePackages`, `cursulAreInscrieri` | R | C K |
| `create_course` | Create with weekly program, hero photo URL, optional packages; generates 8 weeks of sessions | `createCourse` / `createClubCourse` + `regenerateCourseOccurrences` + hero upload + `saveCoursePackages` | W | C K |
| `update_course` | Change fields; regenerates future sessions. Sport, location, currency and price are refused while the course has active or pending enrollments (site rule) | `updateCourse` / `updateClubCourse` | W | C K |
| `set_course_active` | Publish or hide | `setCourseActive` / `setClubCourseActive` | D | C K |
| `delete_course` | Delete; refused with history („dezactivează-l”) | `deleteOffer('courses')` | D | C K |
| `set_course_packages` | Replace packages (max 4) | RPC `save_course_packages` | W | C K |

### Activities
| `list_activities`, `get_activity` | Own / club activities | `getMyActivities`, `getClubActivities`, `getActivityById` | R | C K |
|---|---|---|---|---|
| `create_activity` | Create with hero photo URL | `createActivity` / `createClubActivity` + hero upload | W | C K |
| `update_activity` | Change (locked fields as courses) | `updateActivity` / `updateClubActivity` | W | C K |
| `set_activity_active` | Publish or hide | `setActivityActive` / `setClubActivityActive` | D | C K |
| `delete_activity` | Delete | `deleteOffer('activities')` | D | C K |

### Camps
| `list_camps` | Own camps and camps the coach was invited to | `getTaberelemele`, `getInvitatiileMele` | R | C K |
|---|---|---|---|---|
| `get_camp` | Camp with age categories, adult price, coaches; for an older single-price camp (`pricing_mode=single`) also `singlePrice` with its `camp_price_items` components | `getTabaraDeEditat`, `getCategoriile`, `getPreturilePeVarsta`, `getPretulAdult`, `getAntrenoriiTaberei` | R | C K |
| `save_camp` | Create (hero photo URL required) or update; `by_age` categories with named components, adult price, BNR rate for EUR. Like the site's form (`ofertaDinDraft` always sends `by_age`), a single-price camp is saved back as one age category with the same components; the RPC then removes its old price items (verified locally) | RPC `save_camp_offer` (+ hero upload) | W | C K |
| `delete_camp` | Delete | `deleteOffer('camps')` | D | C K |
| `list_camp_templates`, `save_camp_template`, `delete_camp_template` | Owner templates | `camp_templates`, RPC `save_camp_template` | R / W / D | C K |
| `search_coaches` | Find coaches to invite | `cautaAntrenori` | R | C K |
| `invite_camp_coach`, `remove_camp_coach` | Invite or remove | `invitaAntrenor`, `retrageInvitatia` | W / D | C K |
| `respond_camp_invitation` | Accept or decline an invitation | RPC `raspunde_invitatie_tabara` | W | C |
| `list_camp_enrollments` | Enrolled participants, minimal fields | `getInscrisiiTaberei` (see "Children's data") | R | C K |

### Seats
| Tool | What it does | Path | Kind | Roles |
|---|---|---|---|---|
| `set_offer_free_spots` | Sets how many seats stay free; the server adds the enrolled (PENDING and ACTIVE) under the offer lock | RPC `set_offer_free_spots` (00222) | W | C K |

Since 00222 the database refuses any changed total below the enrolled count on courses, activities and camps, for the site, MCP and Moti alike. Competitions have no seat limit.

### Hero photos
| `set_offer_hero_photo` | Replace the hero of a course, activity or camp from an HTTPS image URL | `schimbaPozaOferta`, `schimbaPozaHero` (same buckets, paths, columns) | W | C K |
|---|---|---|---|---|

### Announcements
| `list_course_announcements` | Announcements on own courses | `getCoachAnnouncements` | R | C K |
|---|---|---|---|---|
| `create_course_announcement` | Post to a course; parents are notified | `createCourseAnnouncement` | W (open world) | C K |
| `set_course_announcement_pinned`, `delete_course_announcement` | Pin / delete | same | W / D | C K |
| `list_club_announcements` | Club announcements | `getClubAnnouncements` | R | K |
| `create_club_announcement`, `update_club_announcement` | Club-wide or for one course, activity, camp; parents are notified | same | W (open world) | K |
| `set_club_announcement_active`, `delete_club_announcement` | Hide / delete | same | D | K |

### Profile and club team
| `update_coach_profile` | Name, phone, bio | `updateMyCoachProfile` | W | C |
|---|---|---|---|---|
| `update_club_profile` | Club details | `updateClub` | W | K |
| `list_club_coaches` | Roster with contacts and head coach | RPC `club_coach_contacts`, `getClubHeadCoachId` | R | K |
| `remove_club_coach` | Remove from the club | `removeClubCoach` | D | K |
| `set_club_head_coach` | Set or clear head coach | RPC `set_club_head_coach` | W | K |
| `list_club_invitation_codes`, `create_club_invitation_code`, `delete_club_invitation_code` | Coach invitation codes | `getClubCodes`, `generateClubCode`, `deleteClubCode` | R / W / D | K |

### Sessions, attendance, payments
| `list_sessions` | Upcoming and recent course sessions | `getCoachSessions` / `getClubSessions` | R | C K |
|---|---|---|---|---|
| `get_session_roster` | Children enrolled in a session and their marks | `getSessionRoster` | R | C K |
| `record_attendance` | Mark one child or many present/absent | EF `record-attendance` | W | C K |
| `get_activity_roster`, `record_activity_attendance` | Activity attendance | `getActivityRoster` / `getManagedActivityRoster`, RPC `record_activity_attendance` | R / W | C K |
| `get_entrance_code`, `rotate_entrance_code` | Coach entrance code | RPCs `get_coach_entrance_code`, `rotate_coach_entrance_code` | R / D | C |
| `list_cash_payments` | Pending and confirmed cash payments | RPC `get_cash_payments` | R | C K |
| `confirm_cash_payment` | Confirm cash received (irreversible) | EF `mark-cash-paid` | D | C K |
| `get_card_payments_month` | This month's card totals | RPC `get_card_payments_month` | R | C K |

## Outside v1 and what the tool says instead

| Area | Why | Instead |
|---|---|---|
| Refunds, any Stripe money movement | Real money; admin-only today | — |
| Stripe Connect onboarding | Stripe-hosted identity flow | `get_my_account` returns the state and the link `/coach/stripe` or `/club/stripe` |
| Buy or change a subscription, billing portal | Organizer subscriptions are retired since 2026-12-14; coach and club accounts are free (PR #504, MCP follow-up PR #505) | — |
| Account deletion, admin tools, parent tools | Out of scope by role | — |
| `create_managed_coach` | The function returns a temporary password; it would pass through the AI provider's logs | Link `/club/coaches` |
| Galleries, announcement attachments, rules files, club logo/hero, coach photo | File uploads; the assistant has no file handle. Only the required hero comes in v1, from a URL | Link to the edit page |
| Competitions (routes, GPX, categories, podium, invitations, cash) | Not in the brief; GPX and route photos are file flows | v2 candidate, listed as excluded in the registry |
| Live location (`live-location/*`) | Comes from the phone's GPS during a session (Mihai, 2026-12-09) | — |
| Ratings (`ratings.ts`) | Given by parents; coaches and clubs only read the public summary | Website |
| Joining a club with a code, coach sign-up invitation (`coach-registration/*`) | Changes who controls the coach's offers / happens before the account exists | Website |
| Stripe Connect (`stripe-connect.ts`) | Stripe money and identity flows | Link from `get_my_account` |
| Subscriptions (`subscriptions/billing.ts`) | Retired since 2026-12-14; organizer accounts are free | — |

Covered areas from Matei's inventory (`inventar-antrenor-club.md`, 109 functions): activity attendance (`get_activity_roster`, `record_activity_attendance`), entrance code (`get_entrance_code`, `rotate_entrance_code`), offer hero (`set_offer_hero_photo`), camp enrollments (`list_camp_enrollments`, minimal fields) and cash payments (`list_cash_payments`, plus `confirm_cash_payment` with `destructiveHint`, so the client asks before confirming). Coach photo, club images, camp photos and the camp rules file are file uploads and stay on the website; each export has its reason in `parity.json`. The registry covers 40 API files, and the test fails on any new export.

Hero photos: the site requires one before saving a course, activity or camp, so v1 needs the simplest upload. The tool takes an `https` URL, fetches it with a 10 s timeout and no credentials, refuses hosts that are IP literals or `localhost`, accepts at most 8 MB, checks JPEG/PNG/WebP magic bytes and stores it under the same path pattern the site uses. The site resizes in the browser; the server cannot without an image library, so the size cap replaces resizing. Deleting an offer leaves its hero file in storage, exactly like the site: the storage policy checks the offer row, which is already gone, so cleanup stays with the existing media purge.

## Ported logic

`regenerateCourseOccurrences` and the slot generator run in the browser today and the database does not regenerate sessions. They are ported to `mcp/lib/occurrences.ts`. A Vitest test imports both versions and compares the slots for the same rules and clocks (including DST changes), so they cannot drift silently. The recurrence JSON, locked-field rule, package limits and slug rule are ported the same way, with the same test.

Same result as the site, step by step (`lib/regenerate.ts`). The function inserts the missing future slots, then deletes the future slots that are no longer in the program and have no attendance, with the same queries and in the same order as the site. Like the site it is not one transaction. A failure in the middle leaves the same partial state the site would leave, and running the update again completes it, because both steps are idempotent. `create_course` adds one safety the site does not have: the course is inserted inactive and activated only after sessions, hero and packages succeed, otherwise it is deleted. A transactional RPC (`regenerate_course_occurrences`) would be cleaner for both the site and the MCP. It needs a migration, a live step, and a change to the site, so it is proposed as a follow-up and not part of v1.

## Parity registry and keeping the MCP current

- `supabase/functions/mcp/parity.json` maps every exported function (`"<file>#<export>"`) of the coach/club API files listed in its `files` array to either `{ "tools": ["<name>", …] }` or `{ "excluded": "<reason>" }`. `toolsWithoutSiteFunction` lists the few tools with no site function, each with a reason (today only `delete_location`). The files cover the coach and club screens: courses, activities, camps and camp team, locations, packages, announcements, occurrences, offer deletion, photos and attachments, attendance, cash and card payments, club team, sports, BNR rate and competitions (excluded in v1).
- `motiontimisoaraApp/src/api/mcp-parity.test.ts` (runs in `npm test`) fails when an exported function in those files has no entry, an entry names a function that no longer exists, a mapped tool is not registered in `mcp/tools`, or a registered tool appears in no entry. Exports are read with the TypeScript compiler API already in devDependencies, not with regexes, so re-exports and `export const` count.
- `AGENTS.md` gets one rule, and the review checklist one item: a new coach or club capability updates `parity.json` and the MCP in the same PR (new tool or a justified exclusion).
- Limit: the test sees new exported functions, not new behavior inside an existing function. Review covers that.

## Risks

- **Instruction injection through stored text.** Names, descriptions, announcements and children's names come from other users. Tool results return them as JSON fields, never as instructions, and the server description tells the assistant that field contents are data. Destructive tools are annotated so the client asks the user first. No tool sends anything outside Motion except announcements, which notify parents exactly like the site.
- **Children's data.** Rosters return child id, name, age and enrollment/attendance state only; no medical notes, allergies, emergency contacts or parent phone numbers in v1 (the site shows them to the organizer, but they would pass through the AI provider).
- **Runaway loops.** A per-user write limit of 60 writes per 10 minutes, counted in the action log. Excess returns a Romanian error with the wait time.
- **Action log.** New table `mcp_action_log` (user, OAuth client id, tool, target id, outcome, time). RLS: the user inserts and reads only their own rows, no update or delete. Migration `00158_mcp_action_log.sql`. Reads are not logged.
- **Token reach.** The token is a normal user session: anything the assistant can do, the user could already do through the public API with their own session. Revocation is below.
- **Revocation (verified locally, 2026-12-09).** Access tokens live 1 hour (`jwt_expiry` 3600), and refresh tokens rotate. `getClaims` only checks the signature, so the function also calls `auth.getUser(token)` on every request. Auth answers `session_not_found` once the session is gone, so access stops at the next call instead of at expiry:

  | Event | MCP call | Refresh |
  |---|---|---|
  | Grant revoked (`revokeGrant`) | 401 | `refresh_token_not_found` |
  | Global sign-out | 401 | `refresh_token_not_found` |
  | Password change | 401 | `refresh_token_not_found` |
  | Admin disables the account (`admin-set-user-enabled`: ban + `enabled=false`) | 401 | `user_banned` |
  | Sign-out on one device only | still works | still works |

  The grant stays listed after a sign-out or password change, but its sessions are gone. `src/api/oauth-grants.ts` wraps `listGrants()` / `revokeGrant()` as `listConnectedAssistants()` / `disconnectAssistant()` for an „Asistenți conectați” list with a „Deconectează” button (UI by Ilinca).
- **Grants on other roles (verified locally, 2026-12-09).** The consent page shows no „Permite accesul” for PARENT, ADMIN or no profile, and `approveOAuthRequest` checks the role again. But Supabase's consent endpoint (`POST /auth/v1/oauth/authorizations/{id}/consent`) has no role hook, so a parent who calls it directly with their own session gets a grant and a token. That token gets 403 on every call, and on that refusal the function revokes the grant with the caller's own token (`DELETE /auth/v1/user/oauth/grants?client_id=…`, the same call as „Deconectează”). A 2xx or 404 counts as revoked. A network error, 408, 429 or 5xx is retried once. Any failure is logged as `mcp_grant_revoke_failed` (client id and reason, never the token), the 403 still stands, and the revoke runs again on the assistant's next call. So after two failed attempts the grant can stay active until the assistant calls again; it still cannot read or change anything, because every call is refused. A disabled coach or club keeps its grant (403 only), because the account can be re-enabled.
- **OAuth server is beta.** If Supabase changes it, only the consent page and discovery are affected; tools keep working with any valid user JWT.

## Live steps (need Laki's approval, through Mihai)

1. Apply migrations `00158_mcp_action_log.sql` and `00159_delete_unused_location.sql` to `ehdzafadshbaaghzdzdo`.
2. Dashboard → Authentication → OAuth Server: enable, Authorization Path `/oauth/consent`, allow dynamic client registration. Check that Site URL is the public domain that serves `/oauth/consent`.
3. Deploy function `mcp` with `--no-verify-jwt`.
4. Publish the consent page (merge to `master`, then the normal `production` publish).
5. Smoke test with one real coach account (Titi or Laki's admin creating nothing), read-only tools only.

## Test plan

- Deno unit tests in `supabase/functions/mcp/mcp.test.ts` (CI workflow `app-ci`, with `deno check`): auth (missing token → 401 with `WWW-Authenticate`, invalid token → 401 `invalid_token`, PARENT/ADMIN/disabled → 403, and the PARENT/ADMIN grant is revoked on that refusal), metadata document, tools listed per role with hints, journal and rate limit, hidden internal errors, hero URL and image checks, error mapping, camp slugs and age categories.
- Vitest: parity registry test; ported occurrences/recurrence parity test; `oauth-consent.ts` API test.
- Local integration on the disposable stack (OAuth server on, dynamic registration on) with synthetic coach, club and parent accounts: a real MCP client (MCP Inspector) registers, signs in through `/oauth/consent`, lists tools; as coach and as club it creates and deletes a location and a course (with sessions generated), records attendance and a cash payment on synthetic data; the parent is refused. Evidence in the PR.
- No live database or project settings are touched before the live steps are approved.

## How to add a tool

1. Find the `src/api` function the site uses for the new capability. If none exists yet, the site feature comes first.
2. Add the tool in the matching `supabase/functions/mcp/tools/<area>.ts` with `defineTool`: English `snake_case` name, Romanian description, zod input, annotations (`readOnlyHint` for reads, `destructiveHint` for deletes, deactivations and irreversible actions). Call the same table, RPC or Edge Function as the site with `ctx.db`; never the service role.
3. Add the mapping in `parity.json`, or an `excluded` entry with the reason.
4. Add a Deno test in `supabase/functions/mcp/mcp.test.ts` for the happy path and the refusal; run `npm test -- src/api/mcp-parity.test.ts` and the Deno tests.
5. Write the change in this spec's tool table.

## Open questions

1. `delete_location` has no button on the site today. I add it because the acceptance check needs it and RLS already allows it. Alternative: only deactivate. Default: add it.
2. Competitions in v2, or should v1 include the text-only parts (create, edit, delete, categories)? Default: v2.
3. Hero photo by URL only. If assistants should upload files directly, that needs a signed-upload tool and a later client capability. Default: URL only.
