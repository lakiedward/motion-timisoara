# Ștergere la cerere: plata neîncasată și contul golit

Când un părinte își șterge contul cu o plată cu cardul începută sau eșuată, rămân plata și un cont fără nume și email
(00219). Politica de confidențialitate spune că le poate cere șterse. Până la ștergerea automată, pașii sunt aceștia.

1. Se verifică cererea. Contul golit nu mai are nume sau email, deci plata se caută după referința Stripe sau după dată,
   sumă și ofertă.
   - Persoana scrie de pe emailul folosit la plată. Îl comparăm cu cel din Stripe, dacă există acolo.
   - Nu cerem numărul cardului sau copia buletinului.
   - Dacă rămân mai multe potriviri sau identitatea nu se confirmă, nu se șterge nimic și i se spune ce informație
     lipsește.
   - Răspunsul pleacă în cel mult o lună de la cerere (GDPR, art. 12).

   Doar prin citire:

   ```sql
   SELECT coalesce(child.parent_id, enrollment.adult_profile_id) AS profile_id, payment.gateway_txn_id, payment.amount,
       payment.created_at, enrollment.kind, enrollment.entity_id
   FROM public.payments payment
   JOIN public.enrollments enrollment ON enrollment.id = payment.enrollment_id
   LEFT JOIN public.children child ON child.id = enrollment.child_id
   WHERE payment.release_confirmed_at IS NOT NULL
     AND (payment.gateway_txn_id = 'REFERINTA'
       OR (payment.amount = SUMA_IN_BANI AND payment.created_at::DATE = 'AAAA-LL-ZZ'));
   ```

2. Se înlocuiește `PROFILE_ID` în `erase.sql` și se rulează cu `execute_sql` sau SQL Editor. Cu `false`, fișierul doar
   arată ce s-ar șterge.
3. Se deschide în Stripe fiecare referință din `stripe_references`. Trebuie să existe și să fie anulată sau expirată,
   fără bani încasați. Altfel nu se șterge nimic.
4. Cu aprobarea lui Laki, se înlocuiește `false` cu `true` și se rulează din nou.

Rezultatul:

- `account_has_other_records = false`: se șterg contul golit, înscrierile și plățile lui.
- `account_has_other_records = true`: se șterg doar plățile neîncasate. Contul golit rămâne pentru celelalte evidențe:
  plăți încasate, prezență, acceptarea termenilor sau rezultate la concurs. I se spune persoanei ce rămâne și de ce.

Fișierul refuză și nu schimbă nimic dacă un cont nu este șters, dacă o plată nu este încă închisă la Stripe sau dacă
există bani de restituit. O rulare greșită nu se poate anula.

Test: `pwsh -File supabase/tests/unpaid-account-erasure/run.ps1`.
