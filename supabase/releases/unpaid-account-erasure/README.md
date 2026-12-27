# Ștergere la cerere: plata neîncasată și contul golit

Când un părinte își șterge contul cu o plată cu cardul începută sau eșuată, rămân plata și un cont fără nume și email
(00219). Politica de confidențialitate spune că le poate cere șterse. Până la ștergerea automată, pașii sunt aceștia.

Cere 00203, 00213 și 00219 pe live. `search.sql` și `erase.sql` se completează într-o copie, în afara repo-ului, și se
rulează cu `execute_sql` sau SQL Editor.

1. Se caută plata cu `search.sql`, doar prin citire. Contul golit nu mai are nume sau email, deci se caută după referința
   Stripe sau după suma totală plătită și ziua din România. Rezultatul are câte un rând pe cont și referință, cu oferta și
   cu „închisă la Stripe”. Se arată toate potrivirile, și cele neînchise.
   - Ziua este cea în care s-a creat plata la noi, nu ultima încercare. Dacă nu apare nimic, se încearcă și ziua înscrierii.
   - Persoana scrie de pe emailul folosit la plată. Îl comparăm cu cel din Stripe, dacă există acolo.
   - Nu cerem numărul cardului sau copia buletinului.
   - Dacă rămân mai multe potriviri sau identitatea nu se confirmă, nu se șterge nimic și i se spune ce informație
     lipsește.
   - Răspunsul pleacă în cel mult o lună de la cerere (GDPR, art. 12).
2. Se înlocuiește `PROFILE_ID` în `erase.sql` și se rulează cu `false`. Fișierul doar arată ce s-ar șterge.
3. Se caută în Stripe fiecare valoare din `stripe_references`. Trebuie să fie anulată sau expirată, fără bani încasați.
   `paymentId:…` înseamnă că la noi nu s-a salvat nicio referință: se caută plata în Stripe după acest cod, în
   metadata `paymentId` și în `paymentIds`, care poate avea mai multe coduri despărțite prin virgulă. Se continuă doar dacă nu există niciuna sau dacă toate sunt anulate sau expirate. Altfel nu se șterge nimic.
4. Cu aprobarea lui Laki, se înlocuiește `false` cu `true`, iar `'REFERINTE_VERIFICATE'` cu toate valorile verificate,
   de exemplu `ARRAY['cs_1', 'cs_2']`, și se rulează din nou. Dacă lista s-a schimbat între timp, fișierul refuză și se
   reia de la pasul 2.
5. Cererea se notează în `private.data_requests` (00231), fără date personale. Numărul rândului intră în răspuns:

   ```sql
   INSERT INTO private.data_requests (kind, received_on) VALUES ('UNPAID_PAYMENT', 'AAAA-LL-ZZ') RETURNING number;
   UPDATE private.data_requests SET outcome = 'ERASED', answered_on = 'AAAA-LL-ZZ', approved_by = 'OWNER',
           approved_on = 'AAAA-LL-ZZ'
       WHERE number = 0 AND kind = 'UNPAID_PAYMENT' AND outcome IS NULL;
   ```

   Dacă plata rămâne, `outcome = 'KEPT'` și se adaugă `reason`: `CARD_OPEN`, `REFUND_OPEN` sau `INVOICED`. Fără o potrivire
   sigură, `outcome = 'NOT_IDENTIFIED'`, `reason = 'NO_UNIQUE_MATCH'`, fără cele două câmpuri de aprobare.
6. Se rulează din nou `search.sql`. Plata ștearsă nu mai trebuie să apară.

Rezultatul:

- `payments` numără toate plățile care se șterg, și cele cash neîncasate, deci poate fi mai mare decât numărul de referințe.
- `account_has_other_records = false`: se șterg contul golit, înscrierile și plățile lui.
- `account_has_other_records = true`: se șterg doar plățile neîncasate. Contul golit rămâne pentru celelalte evidențe:
  plăți încasate, prezență, acceptarea termenilor sau rezultate la concurs. I se spune persoanei ce rămâne și de ce.

Fișierul refuză și nu schimbă nimic dacă un cont nu este șters, dacă o plată nu este confirmată ca închisă la Stripe,
dacă există bani de restituit sau dacă plata are factură. O rulare greșită nu se poate anula.

De știut:

- Conturile șterse înainte de 00219 nu au confirmarea închiderii, deci fișierul le refuză.
- Ștergerea de la noi nu șterge emailul sau plata din Stripe.
- Dacă banii ajung totuși după ștergere, plata nu mai există la noi: se caută și se restituie direct din Stripe.

Test: `pwsh -File supabase/tests/unpaid-account-erasure/run.ps1`.
