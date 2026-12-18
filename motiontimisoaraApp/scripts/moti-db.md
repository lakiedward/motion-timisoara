# Moti cu PostgreSQL local

Folosește numai date fictive. Ai nevoie de PowerShell 7.4+, Node cu dependențele aplicației, Docker cu imaginea indicată în script, Deno cu dependențele în cache și cele trei revizii Git din script (#607, #613 și #614). Din motiontimisoaraApp rulează una dintre comenzi.

    ./scripts/moti-db.ps1
    ./scripts/moti-db.ps1 -Browser

Prima comandă testează ambele roluri. A doua pornește pagina la http://127.0.0.1:3047/ pentru cel mult 15 minute. Poți indica executabilul cu -Deno. Enter în terminal închide proba. La ieșire se elimină containerul temporar și fișierele extrase.

1. Alege profilul. Pentru Antrenor memorează locația Test înainte de exemplu.
2. Folosește exemplul exact din pagină. Alege a doua variantă și coperta de test.
3. La Club scrie „Mai bine avans 25%”. La Antrenor scrie „Schimbă prețul la 15,50 lei”, apoi „Mai bine la 6 și un sfert seara”. Verifică ora 18:00 după prima modificare și 18:15 după a doua.
4. Apasă „Verifică oferta”, apoi „Anulează”. Lista ofertelor trebuie să fie goală într-o sesiune nouă. Verifică din nou și confirmă salvarea.
5. Reîncarcă pagina, alege același profil, apoi „Oferte salvate” și „Redeschide”. Verifică avansul sau prețul și ora. Încearcă „Uită locația”.

Identitățile, răspunsul inițial cu variante, sportul, consumul de test și destinația copertei sunt simulate. Corecturile folosesc interpretarea locală din #607. Selecția temporară folosește SQLite. Salvarea și recitirea folosesc PostgreSQL fără rețea. Nu există furnizor de model, tarifare, publicare, galerie sau PDF în această probă. Serverul este doar pentru calculatorul local, fără autentificare reală.
