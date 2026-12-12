# Moti contextual help: UI delivery plan

Spec: `docs/superpowers/specs/2026-12-12-moti-ajutor-contextual.md`. Branch `feat/moti-guide-ui` from `origin/master` 588f3baf. Backend: Bianca, branch `feat/moti-guide-backend`. Local only.

1. **Shared catalog first.**
   - Add `supabase/functions/_shared/moti/catalog.ts` and `privacy.ts`, with types, helpers and the verified guides for COACH and CLUB.
   - Push them as the first commit so the backend can cherry-pick the file; it must not copy it.
   - Tests: catalog integrity (unique ids, every destination is a route of that role in `router.tsx`, web-only guides avoid forbidden native wording) and `looksSensitive`.
2. **Client logic.**
   - `features/moti/match.ts`: local search.
   - `features/moti/screen.ts`: maps a pathname to a screen key.
   - `src/api/moti.ts`: `askMoti`, which calls `moti-guide` only when `VITE_MOTI_AI=1`, validates the response and maps errors to `unavailable`.
   - `features/moti/answer.ts`: combines the privacy check, the local match, the server and `allowedGuide`.
   - Unit tests for each.
3. **UI.**
   - `MotiProvider` holds the open state and the conversation; it is mounted only for an active COACH or CLUB.
   - `MotiButton` sits in the portal header and sidebar, the native top bar and the menus.
   - `MotiPanel` is a Sheet: bottom on mobile, right from `lg`.
   - Leave protection: the registry in `useLeaveGuard` plus the input tracker and `ConfirmDialog`.
   - Component tests.
4. **Parity and conventions.**
   - Add the `parity.json` exclusion for `moti.ts`.
   - Run `npm run conventions` and keep only the real changes.
5. **Integration with the backend, simulated.**
   - Run Bianca's local `moti-guide` with the simulated OpenAI server.
   - Check the browser at 390×844 and 1440×900 with local coach and club accounts.
   - Cover 3 journeys per role, plus: sensitive text, unavailable, a parent and an admin who do not see Moti, and closing with a half-filled form.
   - Measure the page height in screens and the first-screen elements, before and after.
6. **Checks:** in order, `npm run typecheck`, `npm run lint` (scoped `npx eslint src` while iterating), `npm test`, `npm run build`, then `npm run build:native` with the bundle scan.
7. **Delivery.**
   - Open a separate PR to `master`.
   - Remus reviews it, then Tudor tests it, then Tudor asks Vlad for the clip.
   - Report to Mihai.
   - No merge, publication, keys or live data.

The 40-question Luna test set is in `2026-12-12-moti-luna-40-intrebari.md`.
