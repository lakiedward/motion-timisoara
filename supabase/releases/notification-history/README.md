# Istoricul notificărilor: publicarea migrațiilor 00193–00199

`node supabase/releases/notification-history/build.mjs <folder>` scrie fișierele de rulat și amprenta fiecăruia. Se rulează
doar din SHA-ul aprobat, iar amprentele se compară cu cele din cererea de publicare.

Ordinea:

1. `00193_notification_inbox.sql`: oricând, dar înaintea site-ului care are centrul de notificări. Fără ea, centrul
   arată o eroare.
2. Site-ul cu centrul de notificări și secțiunile din politica de confidențialitate devine public.
3. În aceeași fereastră: `pause.sql`. Dacă `in_flight` nu este 0, se așteaptă și se verifică din nou.
4. `package.sql`: 00194–00198 într-o singură tranzacție. Se oprește singur dacă una dintre cele cinci funcții push
   diferă, dacă jobul este pornit, dacă se trimite ceva sau dacă o parte există deja. Nu rămâne nimic aplicat parțial.
5. Funcția `dispatch-push`, din același SHA.
6. `resume.sql`: cele trei joburi trebuie să fie active.
7. `00199_mcp_inbox_access.sql`, apoi funcția `mcp`.

Verificare după publicare, doar citire: cinci rânduri noi în `supabase_migrations.schema_migrations`, jobul
`notification-import` fără erori în `cron.job_run_details`, `public.web_push_enabled()` întoarce `false`.

Anulare, în ordine inversă: `rollback-00199.sql`; `pause.sql`, funcția `dispatch-push` anterioară,
`rollback-00194-00198.sql`, `resume.sql`; `rollback-00193.sql` doar dacă site-ul cu centrul de notificări nu mai este
public. Istoricul salvat se păstrează la primele două și se șterge la ultima. Rămân scoase din uz legăturile de
notificări din browser; la pregătirea pachetului nu exista niciuna. Dacă există opoziții salvate, anularea se oprește.

Test: `pwsh -File supabase/tests/notification-history-release/run.ps1`.
