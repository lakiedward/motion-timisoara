# Ștergere la cerere: dovada acceptării termenilor

Cere 00203, 00219 și 00231 pe live. Se rulează doar de administratorul bazei, cu `execute_sql` sau SQL Editor. Nimic nu
pornește singur. Ștergerea nu se poate anula.

1. **Primire.** Cererea primește un număr, trecut în răspuns. Se face un rând pentru fiecare dovadă:

   ```sql
   INSERT INTO private.data_requests (kind, received_on) VALUES ('ACCEPTANCE_PROOF', 'AAAA-LL-ZZ') RETURNING number;
   ```

2. **Căutare**, doar citire: `search.sql`, completat într-o copie din afara repo-ului, după referința plății sau factură
   (seria și numărul legate), ori după ofertă, zi și metodă (`CARD` sau `CASH`). Emailul se compară cu cel din Stripe sau
   de pe factură, dacă există. Nu cerem buletinul sau numărul cardului. Fără o potrivire unică nu se șterge nimic:

   ```sql
   UPDATE private.data_requests SET outcome = 'NOT_IDENTIFIED', reason = 'NO_UNIQUE_MATCH', answered_on = 'AAAA-LL-ZZ'
       WHERE number = 0 AND outcome IS NULL;
   ```

3. **Previzualizare**: `SELECT private.answer_acceptance_request(NUMAR, 'DOVADA');`
   - `ERASE`: se poate șterge. `KEEP`: se păstrează, cu motivul și data din `keep_until`.
   - `WAIT` cu `CARD_OPEN`: plățile din `open_payments` nu sunt închise la Stripe. La un cont șters le închide 00219. La un
     cont activ se caută în Stripe; dacă sunt anulate sau expirate, se dau ca al cincilea argument:
     `ARRAY['cs_1', 'paymentId:…']`.
   - `WAIT` cu `RECORD_MISSING`: lipsește o înscriere din dovadă. Se oprește și se cere o decizie.
   - `ask_organizer = true`: oferta s-a încheiat fără plată și fără participare notată. Se întreabă organizatorul.
   - Ce nu știe baza se dă ca al patrulea argument: `'PARTICIPATION'` dacă omul a participat, `'DISPUTE'` dacă există o
     reclamație, un litigiu sau o contestare la bancă.
4. **Cardul lui Laki** arată doar numărul cererii, situația și ce se șterge. După aprobare se rulează aceeași comandă, cu
   decizia aprobată ca al treilea argument:
   `SELECT private.answer_acceptance_request(NUMAR, 'DOVADA', 'ERASE', NULL);`. Dacă situația s-a schimbat între timp, refuză.
   Ștergerea și rândul din evidență se scriu împreună.
5. **Răspunsul** pleacă în cel mult o lună de la primire, cu textul potrivit de la Livia.

**Dovezile păstrate.** `due.sql`, doar citire, arată dovezile al căror motiv s-a schimbat sau al căror termen a trecut și
toate reclamațiile. Pentru fiecare se reia pasul 3 cu același număr de cerere. La o plată trecută în `PARTICIPATION`
argumentul se păstrează.

**Termenul** de 3 ani este o propunere, încă neaprobată. Stă într-un singur loc, `private.acceptance_retention()`. Se
schimbă printr-o migrație care înlocuiește funcția; `due.sql` folosește imediat termenul nou, iar `keep_until` deja
comunicat nu se schimbă singur.

**Evidența** `private.data_requests` nu are nume, email sau text liber. Codul dovezii rămâne doar cât timp dovada e
păstrată. Rândurile încheiate se șterg la 3 ani de la răspuns (propunere), tot manual:

```sql
DELETE FROM private.data_requests
    WHERE acceptance_id IS NULL AND answered_on < CURRENT_DATE - INTERVAL '3 years';
```

**Contul golit** rămâne după ștergerea ultimei dovezi. Dacă are o plată cu cardul neîncasată, se rulează apoi pașii din
`supabase/releases/unpaid-account-erasure`, care șterg și contul dacă nu mai are altă evidență.

Test: `pwsh -File supabase/tests/acceptance-erasure/run.ps1`.
