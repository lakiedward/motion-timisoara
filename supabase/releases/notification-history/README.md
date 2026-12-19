# Istoricul notificărilor: publicarea migrațiilor 00193–00199 și 00223

`node supabase/releases/notification-history/build.mjs <folder>` scrie fișierele de rulat și amprenta fiecăruia. Se rulează
doar din SHA-ul aprobat, iar amprentele se compară cu cele din cererea de publicare.

| Fișier | Cum se rulează |
| --- | --- |
| `00193_notification_inbox.sql` | MCP `apply_migration`, cu numele exact `notification_inbox` |
| `00199_mcp_inbox_access.sql` | MCP `apply_migration`, cu numele exact `mcp_inbox_access` |
| `pause.sql`, `package.sql`, `resume.sql`, `rollback-*.sql` | doar MCP `execute_sql` sau SQL Editor |

`package.sql` nu se rulează cu `apply_migration`: are propria tranzacție și își scrie singur istoricul.

Ordinea:

1. `00193`: oricând, dar înaintea site-ului care are centrul de notificări. Fără ea, centrul arată o eroare.
2. Site-ul cu centrul de notificări și secțiunile din politica de confidențialitate (#581 cu #583) devine public. De aici
   până la pasul 5 totul se face în aceeași fereastră.
3. Imediat: `pause.sql`. Dacă `in_flight` nu este 0, se așteaptă și se verifică din nou.
4. `package.sql`: 00194–00198 și 00223 într-o singură tranzacție. Se oprește singur dacă una dintre cele cinci funcții
   push diferă, dacă jobul este pornit, dacă se trimite ceva sau dacă o parte există deja.
5. Imediat, înainte de orice alt pas: `00199`. Până atunci, un asistent conectat poate citi tipul, pagina și ora
   notificărilor noi fără acordul separat.
6. Funcția `dispatch-push`, din același SHA.
7. `resume.sql`: cele trei joburi trebuie să fie active.
8. Funcția `mcp`.

Dacă `package.sql` dă eroare, expiră sau se pierde conexiunea, nu se lasă jobul oprit: notificările neexpediate expiră
după 24 de ore. Se citește întâi istoricul:

```sql
SELECT count(*) FROM supabase_migrations.schema_migrations WHERE name IN ('notification_events', 'notification_web',
    'notification_objection', 'web_push_gate', 'service_history_only', 'notification_lock_order');
```

- **0**: nu s-a aplicat nimic. Se rulează `resume.sql`; sunt active două joburi, `dispatch-parent-push` și
  `notification-expiry`. Publicarea se reia după ce se află cauza.
- **6**: pachetul este aplicat. Se continuă cu pasul 5.
- **Alt număr**: se oprește totul și se cere o decizie.

Dacă 00199 dă eroare, se citește istoricul. Dacă lipsește, se mai încearcă o dată. Dacă pică din nou, jobul rămâne oprit și
se cere o decizie pe loc. Anularea 00194–00198 nu se rulează automat: ar lăsa funcțiile din 00193 deschise pentru
asistenții conectați.

Verificare după publicare, doar citire: șase rânduri din interogarea de mai sus, jobul `notification-import` fără erori
în `cron.job_run_details`, `public.web_push_enabled()` întoarce `false`.

## Anulare

Implicit se întoarce doar funcția `mcp` anterioară, iar 00199 rămâne: ea oprește asistenții fără acord.

Doar pentru anularea completă, în această ordine: `rollback-00199.sql`; `pause.sql`, cu `in_flight` egal cu 0; funcția
`dispatch-push` anterioară; `rollback-00194-00198.sql`, care scoate și 00223; `resume.sql`; `rollback-00193.sql`, doar
dacă site-ul cu centrul de notificări nu mai este public. După `rollback-00199.sql`, asistenții conectați nu primesc
nicio notificare, indiferent de acord, iar acordurile salvate se șterg.

Istoricul din centrul de notificări se păstrează la primele două și se șterge la ultima. La `rollback-00194-00198.sql` se
pierde și istoricul trimiterilor către browser și rămân scoase din uz legăturile de notificări din browser; la pregătirea
pachetului nu exista niciuna. Dacă există opoziții salvate, anularea se oprește.

## De ce 00223

Confirmarea unei plăți ține înscrierea și aștepta profilul părintelui, iar ștergerea contului le ia invers. Baza oprea una
dintre ele. Acum, dacă profilul este ocupat în acel moment, se sare doar notificarea.

Test: `pwsh -File supabase/tests/notification-history-release/run.ps1`.
