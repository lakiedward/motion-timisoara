# Ștergere la cerere: dovada acceptării termenilor

Cere 00203, 00215, 00219 și 00231 pe live. Se rulează doar de administratorul bazei, cu `execute_sql` sau SQL Editor. Nimic nu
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
   - `ERASE`: se poate șterge. `KEEP`: se păstrează, cu motivul și data din `keep_until`. `WAIT`: lipsește o informație.
   - `KEEP CARD_OPEN`: plățile din `open_payments` nu sunt închise la Stripe. Întâi se încearcă închiderea. La un cont șters
     le închide 00219. La un cont activ se caută în Stripe; cele anulate sau expirate se dau în `p_closed`. Păstrarea se
     aprobă doar dacă plata nu se închide până la termenul răspunsului.
   - `ask_organizer = true`: oferta sau cel puțin o ședință s-a ținut, fără plată și fără participare notată. Se întreabă
     organizatorul, apoi se folosește una din variantele de mai jos.
   - `WAIT RECORD_MISSING`: o înscriere din dovadă nu mai există, de obicei pentru că părintele a șters profilul copilului.
     Se caută în Stripe după emailul persoanei și ziua acceptării și se întreabă organizatorul.
   - `WAIT DATE_MISSING`: au existat bani sau participare, dar baza nu are data. Se caută ultima dată și se dă cu
     `PARTICIPATION` și `p_known_on`. Dacă data nu se poate afla, se folosește ultima dată pe care o putem dovedi, de
     exemplu ziua acceptării sau a creării plății, niciodată ziua de azi.
   - La o restituire pe card, baza știe doar ziua în care a fost pornită. Dacă Stripe a confirmat-o mai târziu, ziua
     confirmării se dă tot cu `PARTICIPATION` și `p_known_on`.

   Prima rulare este mereu fără alte argumente: arată participarea notată deja, în `known` și `known_on`. `CHECKED` sau
   `UNKNOWN` trece peste ea fără avertisment, deci nu se folosește dacă `known` este `PARTICIPATION`.

   Ce am aflat în afara bazei se adaugă la aceeași comandă. O dată dinaintea acceptării este refuzată, iar la `CHECKED` și
   una dinaintea primirii cererii:

   | Situația | Argumente |
   |---|---|
   | Stripe nu arată bani, restituire sau plată deschisă, iar organizatorul confirmă: fără bani, participare sau reclamație | `p_known => 'CHECKED', p_known_on => 'ZIUA VERIFICĂRII'` |
   | Au existat bani sau participare | `p_known => 'PARTICIPATION', p_known_on => 'ULTIMA DATĂ'` |
   | Înscrierea lipsește și nu se poate afla | `p_known => 'UNKNOWN'` |
   | Reclamație, litigiu sau contestare la bancă | `p_dispute => true` |
   | Plăți anulate sau expirate în Stripe | `p_closed => ARRAY['cs_1', 'paymentId:…']` |

   Dacă Stripe arată o plată deschisă pentru o înscriere care nu mai există, baza nu o vede: ne oprim până se închide plata.

   „Ultima dată” este ultima plată sau participare. La un curs, dacă nu se știe, este anularea înscrierii sau ultima
   ședință ținută înainte de ea. La curs data se scrie mereu de mână, pentru că baza nu are data anulării.
   Cu `UNKNOWN`, dovada se păstrează cel mult trei luni de la primirea cererii; după ele, fără niciun semn de bani,
   participare sau reclamație, decizia devine `ERASE`.

   Previzualizarea blochează rândurile, deci nu merge într-o tranzacție `READ ONLY`. Acolo se folosește
   `SELECT private.review_acceptance('DOVADA');`.
4. **Cardul lui Laki** arată doar numărul cererii, situația și ce se șterge. După aprobare se rulează aceeași comandă, cu
   aceleași argumente și cu valoarea din `approval` în `p_approved`. Dacă decizia, motivul sau data s-au schimbat între
   timp, refuză:

   ```sql
   SELECT private.answer_acceptance_request(NUMAR, 'DOVADA', p_approved => 'ERASE',
       p_known => 'CHECKED', p_known_on => 'AAAA-LL-ZZ');
   SELECT private.answer_acceptance_request(NUMAR, 'DOVADA', p_approved => 'KEEP PAID_OR_PARTICIPATED AAAA-LL-ZZ',
       p_known => 'PARTICIPATION', p_known_on => 'AAAA-LL-ZZ');
   SELECT private.answer_acceptance_request(NUMAR, 'DOVADA', p_approved => 'KEEP CARD_OPEN');
   ```

   Dacă baza răspunde `deadlock detected`, de exemplu când se reînnoiește chiar atunci un curs, nu s-a schimbat nimic și se
   reia comanda.

   Ștergerea și rândul din evidență se scriu împreună. Verificarea după ștergere, doar citire, trebuie să arate
   `ERASED`, `true` și 0:

   ```sql
   SELECT outcome, acceptance_id IS NULL, (SELECT count(*) FROM public.checkout_acceptances WHERE id = 'DOVADA')
       FROM private.data_requests WHERE number = NUMAR;
   ```

5. **Răspunsul** pleacă în cel mult o lună de la primire, cu textul potrivit de la Livia. `CARD_OPEN` are textul D, iar
   `RECORD_MISSING` textul E.

**Dovezile păstrate.** `due.sql`, doar citire, arată dovezile al căror motiv s-a schimbat sau al căror termen a trecut,
plus toate reclamațiile și plățile deschise. Pentru fiecare se reia pasul 3 cu același număr, fără o cerere nouă. O dată
promisă care a trecut apare mereu, și dacă motivul a rămas același. Termenul se mută doar dacă a apărut între timp o plată,
o restituire sau o participare: cere decizie nouă, cu aprobare, și un răspuns nou către client, cu data nouă.
Reclamația nu se ține minte la reluare: la un rând păstrat cu `DISPUTE` se confirmă întâi că s-a închis, altfel se dă din
nou `p_dispute => true`. Fără asta, previzualizarea poate arăta `ERASE`.
Participarea și data ei rămân în evidență și sunt folosite singure la reluare, la orice cerere despre aceeași dovadă.

**Publicarea textelor.** Formularea că dovada se poate șterge la cerere (#620, #647) apare pe site doar după ce 00231 este
aplicată și verificată pe live. Până atunci baza refuză ștergerea.

**Termenul** de 3 ani a fost ales pe 21 decembrie 2026. 00231 nu se aplică înainte de confirmarea finală a termenului. Se socotește de la cea mai recentă dată dintre finalul ofertei, plată, restituire și
participare; la o ofertă cu dată de final, participarea nu trece de ea. Curățarea numelor sau alte modificări ale rândurilor
nu îl mută. Stă într-un singur loc, `private.acceptance_retention()`. Se
schimbă printr-o migrație care înlocuiește funcția; `due.sql` folosește imediat termenul nou, iar `keep_until` deja
comunicat nu se schimbă singur.

**Evidența** `private.data_requests` nu are nume, email sau text liber. Codul dovezii rămâne doar cât timp dovada e
păstrată. Rândurile încheiate se șterg la 3 ani de la ultima decizie (ales pe 21 decembrie 2026, cu aceeași
condiție), tot manual. Un rând încă legat de o dovadă păstrată nu se șterge:

```sql
DELETE FROM private.data_requests
    WHERE acceptance_id IS NULL AND greatest(answered_on, approved_on) < CURRENT_DATE - INTERVAL '3 years';
```

**Contul golit** rămâne după ștergerea ultimei dovezi. Dacă are o plată cu cardul neîncasată, se rulează apoi pașii din
`supabase/releases/unpaid-account-erasure`, care șterg și contul dacă nu mai are altă evidență.

Test: `pwsh -File supabase/tests/acceptance-erasure/run.ps1`.
