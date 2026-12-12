# Moti: contextual help for coaches and clubs

Date: 2026-12-12. Owner (UI, catalog, client): Ilinca UI Motion. Backend (`moti-guide` Edge Function): Bianca Backend Motion. Requested by Laki through Mihai Motion ("Ok continua cu luna si implementează agentul"). Source plan: `Plan-Moti-Motion.md` (12 December 2026).

Status: **local implementation only**. No API key, no cost, no live data, no merge and no publication in this task.

## Goal

A signed-in coach or club user presses **Ajutor** and gets:

- three suggestions for the current screen;
- a Romanian chat field;
- a short answer with verified steps and one button that opens the right screen.

Moti never fills, saves or deletes anything. The user completes and saves the form themselves. There are no voice, MCP actions or field highlighting in this version.

Parents, admins and signed-out visitors do not see Moti. The server refuses them as well (403). An ADMIN who opens `/coach/*` gets no Moti either.

## What the user sees

```
Header (mobile 390x844)              Panel (bottom sheet, max 85dvh)
[≡] Motion        [? Ajutor] [AB]    Moti · Ajutor                   [x]
                                     Sugestii pentru ecranul ăsta:
                                     (Unde adaug o locație nouă?) ...
                                     ─────────────────────────────────
                                     Tu: Unde pun piscina nouă?
                                     Moti: Adaugi locația din Locații.
                                       [Adaugă locație] [Arată-mi pașii]
                                     ─────────────────────────────────
                                     [Întreabă ceva…            ] [→]
```

**Where the Ajutor button is:**

- **Web, under 1024 px:** in the sticky portal header, next to the profile chip. It has an icon and the text "Ajutor", with a touch target of at least 44 px.
- **Web, from 1024 px:** in the sidebar, above the theme row. The panel opens from the right, at most 448 px wide (`sm:max-w-md`).
- **Native (Capacitor):** in the top bar, before the theme toggle, for COACH and CLUB only.
- **Menus:** the mobile drawer and the native account page also list "Ajutor Moti". Both open the same panel.

**How the panel behaves:**

- **Opening on a screen:** the panel shows up to 3 suggestions for that screen. Screens with fewer than 3 are filled with the dashboard's. After the first answer they fold under a „Sugestii pentru ecranul ăsta” toggle.
- **Pressing a suggestion:** Moti answers it straight from the catalog. This never calls the server.
- **The answer:**
  - one short sentence, plus the destination button;
  - "Arată-mi pașii" expands the numbered steps, which use the exact button labels of the app;
  - when Moti is unsure, it shows up to three "Te referi la:" choices.
- **No guide found:** Moti says so plainly and lists the categories: Cursuri, Activități, Tabere, Concursuri, Locații, Prezență, Plăți, Anunțuri, Profil.
- **Closing the panel:** the panel unmounts nothing in the page. A form in progress keeps its values.
- **Memory:** the conversation stays in memory while the app is open, up to the last 6 exchanges. It is never stored.

## Form protection

The destination button calls `navigate()`. It never sets `window.location`.

1. **Forms with `useLeaveGuard`** (club activity, child form): the guard already blocks in-app navigation and shows `LeaveFormDialog`. The coach course and activity forms guard only their own back and cancel buttons, so they fall under point 2.
   - `useLeaveGuard` now also reports, through a tiny registry (`leave-guard-registry.ts`), whether a guard is armed.
   - When one is armed, Moti closes the panel and navigates. The existing dialog asks once.
2. **Other screens:** Moti tracks `input` and `change` events outside its own panel since the route was entered.
   - If anything was typed and the destination path differs, Moti asks first with the existing `LeaveFormDialog`: "Renunți la modificări?", with the buttons "Rămân" and "Renunț".
   - The tracker belongs to one visit (the router's `location.key`), so a page reached again starts clean.
3. **Destination equals the current path:** Moti only closes the panel.

## Catalog (shared with the backend)

Location: `supabase/functions/_shared/moti/catalog.ts`. It is plain TypeScript with no imports, so the app imports it the same way as `_shared/price-snapshot`, and the Edge Function imports it directly. The UI owns it; the backend only reads it.

```ts
type MotiRole = 'COACH' | 'CLUB'
type MotiPlatform = 'web' | 'native'
type MotiScreen = (typeof MOTI_SCREENS)[number]
interface MotiGuide {
  id: string
  category: MotiCategory
  roles: readonly MotiRole[]
  platforms: readonly MotiPlatform[]
  screens: readonly MotiScreen[]
  title: string
  answer: string
  phrases: readonly string[]
  steps: readonly string[]
  destination: { path: string; label: string }
}
```

**Guides and routes:**

- **One guide per role and destination.** For example, `coach.course-new` goes to `/coach/courses/new` and `club.course-new` to `/club/courses/new`, so a destination never depends on runtime data.
- **Allowed destinations** are static routes only, with no `:id`. A guide about editing something points to the list page, and the steps say which row action to press.
- **Every destination must exist in `router.tsx`** for that role. A test parses the router and fails on a missing route. That makes a renamed menu or form break the build, as the plan requires.

**Exported helpers:**

- `MOTI_SCREENS`, `MOTI_CATEGORIES` and `MOTI_GUIDES`;
- `guidesForRole(role)`, `guideById(id)`, `isMotiScreen(key)` and `allowedGuide(id, role, platform)`;
- `_shared/moti/privacy.ts` exports `looksSensitive(text)`, which detects a CNP, a phone number, an email, an IBAN or card number, or a child's name pattern.

**Platform rule:** guides for subscription pages are `platforms: ['web']`. Their text avoids the wording that `scripts/native-bundle-scan.mjs` forbids, because the catalog also ships in the native bundle.

At least 20 questions per role are covered. Each guide's steps were checked against the component source (file:line in the PR) and in the browser for the three journeys per role listed in the plan.

## How an answer is chosen

```mermaid
flowchart TD
  Q[Question or suggestion] --> S{looksSensitive?}
  S -- yes --> R[Ask to rephrase without personal data. Nothing is sent.]
  S -- no --> M{Names a feature Motion lacks? SMS, chat apps, export}
  M -- yes --> X[Say Motion has no such feature. No guide, nothing sent.]
  M -- no --> L{Local match confident?}
  L -- yes --> G[Show guide]
  L -- no --> A{AI enabled: VITE_MOTI_AI=1?}
  A -- no --> F[Local fallback: candidates or categories]
  A -- yes --> E[moti-guide question, screen]
  E -- match + allowedGuide --> G
  E -- clarify --> C[Te referi la: top local candidates, or ask for details with the categories]
  E -- none --> N[No guide + categories]
  E -- sensitive --> R
  E -- unavailable / error / not allowed --> F
```

**The local match** (`features/moti/match.ts`):

- It lowercases the text, removes diacritics, tokenises and drops Romanian stop words, then scores guide phrases and the title.
- A match is **confident** when all three hold:
  - the best score passes the threshold;
  - it beats the second score by a margin;
  - the question shares at least two distinct words with the guide, or one word that no other guide of the role uses, in a question of at least two distinct words.
- One word alone ("poze", or "poze poze") is an intention without an action, so the server decides it or asks for details. Repeated words count once.
- **Missing features:** `MOTI_MISSING_CAPABILITIES` in `_shared/moti/capabilities.ts` lists them: SMS, chat apps, export to Excel or CSV. A question that asks for one gets no guide, even when the model picks one.
  - Asking means the channel word comes with a verb of that capability: send, write, post or notify for SMS and chat apps; export, download, save or "vreau" for Excel and CSV. An undetermined request noun ("mesaj", "notificare", "anunț") also counts, unless the sentence is about receiving or checking ("primit", "verific", "văd"): then the message is one that arrived, not one to send. Definite nouns such as "notificarea" or "mesajul" refer to something that exists and do not. Each sentence is judged on its own.
  - A channel that is only mentioned keeps the normal path: "Unde văd SMS-ul de confirmare a plății?" opens card payments.
  - A channel after "fără" or "nu prin / nu pe" is excluded, until a turn such as "dar" or "ci": "Cum postez un anunț fără WhatsApp?" opens announcements, while "fără email, dar prin WhatsApp" is still a missing feature.
- **The 40-question gate:** `luna-replay.test.ts` replays the saved answers of the real Luna pilot (12 December 2026) against `answerWith`, offline.
- Otherwise the top 3 become candidates.

The local match works with no network and no AI. It is also what users get whenever the AI is off, over budget or failing.

## Backend contract (agreed with Bianca, 12 December 2026)

```
POST functions/v1/moti-guide        Authorization: user JWT
in : { question: string (trimmed, 1-300), screen: MotiScreen }
out: 200 { status: 'match' | 'clarify' | 'none' | 'sensitive' | 'unavailable', guideId?: string }
     400 invalid input, 403 role is not an active COACH or CLUB
```

**What gets sent:** only the question and the screen key. No ids, form contents, platform or user data.

**On the server:**

- it reads the role from `profiles.role` through `activeRole`;
- it runs `looksSensitive` again;
- it sends the model only `{id, title, phrases}` of `guidesForRole(role)`, with a strict JSON schema whose enum is those ids;
- it stores no conversations and logs no question text.

**When the server answers `unavailable`:** with no key, with `MOTI_AI_ENABLED` not `true`, at the rate limit or budget, or on a provider error.

**On the client:**

- it checks `guideId` again with `allowedGuide(id, role, platform)`;
- it never opens a server-supplied URL.

**Kill switches:** the client calls the function only when `VITE_MOTI_AI === '1'`; the default is off. The server switch is separate, so the AI can be turned off without touching the guide.

## Privacy

- **The question:** it reaches the server only after the local privacy check.
- **The screen:** only its key is sent (for example `locations`; screen keys do not include the role), never the URL.
- **Telemetry:** none in this version. Aggregate counts come later, after the plan's pilot approval.

## MCP parity

The MCP parity registry gets an exclusion for `src/api/moti.ts#askMoti`. It is help for navigating the app's own screens, and an AI assistant connected through MCP already works on the data with its own tools.

## Out of scope (later, separate decisions)

- field highlighting and visual tours;
- MCP actions and voice;
- aggregate metrics;
- the 40-question Luna pilot run. The question set is prepared in `docs/superpowers/plans/2026-12-12-moti-luna-40-intrebari.md` with the expected guide ids.

## Testing

**Unit tests:**

- the catalog: unique ids, routes present in the router, roles, the platform rule, and no forbidden native wording;
- `match.ts`, including questions without diacritics and vague questions;
- `privacy.ts`;
- `askMoti`, with the function simulated: every status, errors, and a guide that is not allowed.

**Component tests:**

- visibility by role;
- suggestions per screen;
- the chat flow;
- form protection in both modes;
- closing keeps the form value;
- the native subscription guide is hidden.

**Integration:** the full browser path at 390×844 and 1440×900, against Bianca's local function with the simulated OpenAI server, using local accounts only.

**Native:** `npm run build:native` with the bundle scan.
