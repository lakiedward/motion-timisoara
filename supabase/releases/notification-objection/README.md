# Istoricul notificărilor: opoziție și reluare

Cere 00194–00199 și 00231 pe live. Se rulează doar de administratorul bazei, cu cardul lui Laki.

1. Cererea vine de pe emailul contului. Primește un număr:

   ```sql
   INSERT INTO private.data_requests (kind, received_on) VALUES ('NOTIFICATION_OBJECTION', 'AAAA-LL-ZZ') RETURNING number;
   ```

   La reluare, `kind` este `NOTIFICATION_RESUME`.
2. `history.sql` se completează într-o copie din afara repo-ului, pe ultima linie: numărul cererii, `PROFILE_ID` și
   `OPRESTE` sau `REIA`. Cu `false` doar arată situația.
3. După aprobare se schimbă `false` în `true` și se rulează din nou. Evidența se completează în aceeași operație.

**Oprire:** șterge istoricul, pune contul pe lista de excludere și oprește browserele și permisiunile asistenților.

**Reluare:** scoate contul de pe listă. Notificările șterse nu revin, iar cele petrecute înainte de reluare nu se adaugă:
dacă una așteaptă încă prelucrarea, fișierul refuză și se rulează din nou peste un minut. Un anunț programat pentru mai
târziu apare la ora lui, la fel ca o notificare amânată, de exemplu cererea de părere ținută până la 10:00. Asistenții
și browserele rămân opriți până îi permite omul din nou.

Refuzul sau admiterea parțială nu schimbă nimic în cont; se notează doar în evidență, cu motivul `LEGAL_CLAIM` sau
`OVERRIDING_GROUND`:

```sql
UPDATE private.data_requests SET outcome = 'REFUSED', reason = 'LEGAL_CLAIM', answered_on = 'AAAA-LL-ZZ',
        approved_by = 'OWNER', approved_on = 'AAAA-LL-ZZ'
    WHERE number = 0 AND kind = 'NOTIFICATION_OBJECTION' AND outcome IS NULL;
```

La admiterea parțială, `outcome = 'PARTIAL'`. După oprire sau reluare, rularea cu `true` întoarce situația din cont:
`excluded` trebuie să fie `true` la oprire și `false` la reluare, iar restul valorilor 0.

Test: `pwsh -File supabase/tests/acceptance-erasure/run.ps1`.
