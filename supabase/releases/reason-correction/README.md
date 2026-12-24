# Nume rămase în motivele rambursărilor și anulărilor

Motivele se scriu liber de administrator sau organizator și pot conține numele unei persoane. Fișierele se completează
într-o copie, în afara repo-ului. Se rulează în SQL Editor, ca textele să nu ajungă într-o conversație; `execute_sql` se
folosește doar pentru numere. Merg și înainte, și după migrația care
adaugă `camp_cancellations` (00215).

## Verificarea motivelor vechi, o singură dată, înainte de publicarea noii politici

1. Se rulează `check.sql`. Doar citește și întoarce numere, fără texte. Creează o funcție temporară, deci nu merge
   într-o tranzacție `READ ONLY`.
   - `conține numele`: motivul are, ca un cuvânt întreg, o parte de cel puțin 3 litere din numele copilului sau al
     titularului contului. Literele mari și diacriticele nu contează.
   - `plata sau persoana lipsește`: rambursarea a rămas după ștergerea plății, deci nu se mai știe numele.
   - `date șterse`: copilul sau contul e golit, deci numele nu mai poate fi comparat.
   - `restul motivelor`: pot conține un telefon, un email, un diminutiv, un nume scris greșit sau al altcuiva.
2. Ultima linie devine `SELECT * FROM pg_temp.written_reasons();` și se citește fiecare rând. Textele nu se copiază în
   rapoarte sau în chat.
3. Corectarea se face cu pașii de mai jos, după aprobarea lui Laki.
4. Se raportează „N găsite, N citite, N corectate”. Rândurile „de citit” rămân numărate și după corectare.

Verificarea se repetă dacă 00215 ajunge pe live înainte de publicarea politicii. Motivele rambursărilor de abonament nu
sunt incluse; ele privesc antrenori și cluburi.

## Corectarea unui motiv, la cerere

1. Se confirmă identitatea persoanei, ca la [ștergerea la cerere](../unpaid-account-erasure/README.md).
2. Se găsește motivul. În `check.sql`, ultima linie devine:

   ```sql
   SELECT * FROM pg_temp.written_reasons() WHERE 'ID' IN (row_id::TEXT, payment_id::TEXT, enrollment_id::TEXT, profile_id::TEXT);
   ```

   `ID` este codul contului, al înscrierii, al plății sau al rambursării. Apar toate motivele legate de el, și cele fără
   nume. Dacă plata a fost ștearsă, se caută după sumă și ziua rambursării:

   ```sql
   SELECT * FROM pg_temp.written_reasons() WHERE payment_id IS NULL AND source = 'payment_refunds'
       AND amount = SUMA_IN_BANI AND (written_at AT TIME ZONE 'Europe/Bucharest')::DATE = 'AAAA-LL-ZZ';
   ```
3. În `correct.sql` se completează sursa (`payment_refunds` sau `camp_cancellations`), `row_id` și `field` din rezultat,
   textul actual exact și textul corectat. Un apostrof din text se scrie de două ori. Textul corectat păstrează motivul,
   fără date personale.
4. Cu `false` se vede ce s-ar schimba. Cu aprobarea lui Laki, `false` devine `true` și se rulează din nou.
5. Când organizatorul anulează, același motiv poate fi și în `camp_cancellations`, și în `payment_refunds`. Se corectează
   ambele, apoi se repetă căutarea.
6. Se notează data cererii, data răspunsului și cine a aprobat, fără textul vechi și fără date personale. Locul îl
   stabilește Livia.

Fișierul refuză dacă textul s-a schimbat între timp sau dacă se cere alt câmp. Suma, data și tipul nu se modifică. Textul
vechi nu se păstrează, deci corectarea nu se poate anula.

Test: `pwsh -File supabase/tests/reason-correction/run.ps1`.
