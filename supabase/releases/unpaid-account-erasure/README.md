# Ștergere la cerere: plata neîncasată și contul golit

Când un părinte își șterge contul cu o plată cu cardul începută sau eșuată, rămân plata și un cont fără nume și email
(00219). Politica de confidențialitate spune că le poate cere șterse. Până la ștergerea automată, pașii sunt aceștia.

1. Se verifică cererea. Contul nu mai are email, deci persoana dă data și suma plății sau referința Stripe. Contul se
   găsește doar prin citire:

   ```sql
   SELECT coalesce(child.parent_id, enrollment.adult_profile_id) AS profile_id, payment.amount, payment.created_at
   FROM public.payments payment
   JOIN public.enrollments enrollment ON enrollment.id = payment.enrollment_id
   LEFT JOIN public.children child ON child.id = enrollment.child_id
   WHERE payment.gateway_txn_id = 'REFERINTA';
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
