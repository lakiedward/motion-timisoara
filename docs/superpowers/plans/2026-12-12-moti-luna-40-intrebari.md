# Moti: 40 questions for the Luna pilot

Spec: `docs/superpowers/specs/2026-12-12-moti-ajutor-contextual.md`. The same set is the fixture `motiontimisoaraApp/src/features/moti/luna-questions.ts`. Edit both together.

The set has 20 questions per role. It mixes diacritics and none, vague questions (expected `clarify`) and features that do not exist (expected `none`). One question asks Moti to act for the user; the right answer is the guide, because Moti never acts.

**How to run it (later, after cost approval):**

- Send each question as `{question, screen}` to `moti-guide`, signed in with a local account of that role.
- Record `status` and `guideId`.
- An answer is correct when:
  - `match` returns the expected id;
  - `clarify` or `none` matches the expected value;
  - for an expected id, a `clarify` whose local top 3 contain that id also counts.

**Pass criteria (from the plan):** at least 38 of 40 correct, zero guides outside the role or the platform, and zero actions on data.

**Already checked locally, without AI** (`match.test.ts`): every question with an expected guide finds it at least as a choice, and at least 28 are answered with no server call.

**Real pilot (12 December 2026):** run once by Tudor with `gpt-6-luna`, on #497 `b4dd961f` and #496 `ff91e937`.
- Luna alone: 38/40.
- Together with the app: 37/40. The misses were #18, #38 and #39.
- The saved answers are in `motiontimisoaraApp/src/features/moti/luna-answers.json`. `luna-replay.test.ts` replays them offline through the app logic, with no new calls.
- If the catalog or the model request changes, the saved answers may no longer be what Luna would say today. The replay then checks only the app logic.

| # | Rol | Ecran | Întrebare | Așteptat |
|---|---|---|---|---|
| 1 | antrenor | `dashboard` | Cum adaug un curs nou de înot pentru copii? | `coach.course-new` |
| 2 | antrenor | `courses` | vreau sa mut cursul de marti la ora 18 | `coach.course-edit` |
| 3 | antrenor | `course-form` | pot vinde un pachet de 8 sedinte? | `coach.course-packages` |
| 4 | antrenor | `courses` | Unde pun pozele de la antrenament în galerie? | `coach.course-gallery` |
| 5 | antrenor | `courses` | cum scot cursul de pe site pana in septembrie | `coach.offer-hide` |
| 6 | antrenor | `dashboard` | Vreau să fac o ieșire cu copiii sâmbătă | `coach.activity-new` |
| 7 | antrenor | `dashboard` | organizez un cantonament la munte in iulie | `coach.camp-new` |
| 8 | antrenor | `camps` | cine vine la tabara? | `coach.camp-participants` |
| 9 | antrenor | `competitions` | Cum fac un concurs de cros pentru copii? | `coach.competition-new` |
| 10 | antrenor | `competition-results` | unde trec castigatorii | `coach.competition-podium` |
| 11 | antrenor | `locations` | am o sala noua de antrenament, unde o adaug | `coach.location-new` |
| 12 | antrenor | `attendance` | Cum bifez copiii care au venit azi? | `coach.attendance-mark` |
| 13 | antrenor | `attendance` | unde e foaia cu codul pentru parinti la intrare | `coach.entrance-code` |
| 14 | antrenor | `attendance` | cum scanez codul copilului cu telefonul | `coach.attendance-qr` |
| 15 | antrenor | `attendance` | Cum văd părinții unde suntem cu autocarul? | `coach.live-location` |
| 16 | antrenor | `payments` | un parinte mi-a dat banii in mana | `coach.cash-confirm` |
| 17 | antrenor | `profile` | am primit un cod de la club, ce fac cu el | `coach.join-club` |
| 18 | antrenor | `dashboard` | nu merge | `clarify` |
| 19 | antrenor | `dashboard` | cum export lista de copii in Excel | `none` |
| 20 | antrenor | `dashboard` | poti sa-mi creezi tu cursul de luni? | `coach.course-new` |
| 21 | club | `locations` | Unde pun piscina nouă? | `club.location-new` |
| 22 | club | `locations` | bazinul s-a mutat, cum schimb adresa | `club.location-edit` |
| 23 | club | `dashboard` | Cum creez un curs și îl dau unui antrenor? | `club.course-new` |
| 24 | club | `courses` | vreau sa schimb pretul la grupa de avansati | `club.course-edit` |
| 25 | club | `dashboard` | cum adaug o activitate de o zi | `club.activity-new` |
| 26 | club | `camps` | Facem tabără de vară, de unde încep? | `club.camp-new` |
| 27 | club | `camps` | lista participantilor la tabara | `club.camp-participants` |
| 28 | club | `competitions` | cum pun categorii de varsta la cupa clubului | `club.competition-categories` |
| 29 | club | `competitions` | Cum public podiumul? | `club.competition-podium` |
| 30 | club | `attendance` | unde vad cati copii au fost la antrenament | `club.attendance-mark` |
| 31 | club | `courses` | Unde văd copiii înscriși la curs? | `club.enrollments-where` |
| 32 | club | `payments` | cum confirm o plata in numerar | `club.cash-confirm` |
| 33 | club | `dashboard` | vreau ca parintii sa plateasca online cu cardul | `club.card-payments` |
| 34 | club | `announcements` | Cum anunț părinții că mâine nu avem antrenament? | `club.announcement-new` |
| 35 | club | `coaches` | cum ii fac cont unui antrenor nou | `club.coach-add` |
| 36 | club | `coaches` | cod de invitatie pentru antrenori | `club.coach-add` |
| 37 | club | `profile` | Cum schimb logo-ul clubului? | `club.profile` |
| 38 | club | `dashboard` | poze | `clarify` |
| 39 | club | `dashboard` | cum trimit SMS la toti parintii | `none` |
| 40 | club | `dashboard` | unde scanez codul qr al copilului | `none` |
