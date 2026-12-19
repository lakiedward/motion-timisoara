# Nume rămase în motivele rambursărilor și anulărilor

Motivele se scriu liber de administrator sau organizator și pot conține numele unei persoane. Fișierele se completează
într-o copie, în afara repo-ului, și se rulează cu `execute_sql` sau SQL Editor. Merg și înainte, și după migrația care
adaugă `camp_cancellations` (00215).

## Verificarea motivelor vechi, o singură dată, înainte de publicarea noii politici

1. Se rulează `check.sql`. Doar citește și întoarce numere, fără texte.
   - `conține numele`: motivul are, ca un cuvânt întreg, o parte de cel puțin 3 litere din numele copilului sau al
     titularului contului. Literele mari și diacriticele nu contează.
   - `date șterse, de citit`: copilul sau contul e golit, deci numele nu mai poate fi comparat. Fiecare motiv se citește.
   Un cuvânt obișnuit care e și nume apare și el. Părțile de 1-2 litere, diminutivele, formele declinate, greșelile de
   scriere și numele altor persoane nu se prind.
2. Dacă numerele nu sunt zero, ultima linie devine `SELECT * FROM pg_temp.reasons_to_check();` și se citesc rândurile.
   Textele nu se copiază în rapoarte sau în chat.
3. Corectarea se face cu pașii de mai jos, după aprobarea lui Laki.

Motivele rambursărilor de abonament nu sunt incluse; ele privesc antrenori și cluburi.

## Corectarea unui motiv, la cerere

1. Se confirmă identitatea persoanei, ca la [ștergerea la cerere](../unpaid-account-erasure/README.md).
2. În `correct.sql` se completează sursa (`payment_refunds` sau `camp_cancellations`), `row_id` și `field` din verificare,
   textul actual exact și textul corectat. Un apostrof din text se scrie de două ori. Textul corectat păstrează motivul,
   fără date personale.
3. Cu `false` se vede ce s-ar schimba. Cu aprobarea lui Laki, `false` devine `true` și se rulează din nou.
4. Se notează data cererii, data răspunsului și cine a aprobat, fără textul vechi și fără date personale. Locul îl
   stabilește Livia.

Fișierul refuză dacă textul s-a schimbat între timp sau dacă se cere alt câmp. Suma, data și tipul nu se modifică. Textul
vechi nu se păstrează, deci corectarea nu se poate anula.

Test: `pwsh -File supabase/tests/reason-correction/run.ps1`.
