# Moti cu PostgreSQL local

Folosește numai date fictive. Ai nevoie de PowerShell 7.4+, Node cu dependențele aplicației, Docker cu imaginea indicată în script, Deno cu dependențele în cache și cele trei revizii Git din script (interpret 244fad4e, handler și migrări 1e85eac8, selecție 1cdfc7f8). Din motiontimisoaraApp rulează una dintre comenzi.

    ./scripts/moti-db.ps1
    ./scripts/moti-db.ps1 -Browser

Prima comandă testează ambele roluri. După „Nu o mai salva” și după butonul „Anulează”, încearcă din nou confirmarea anulată și verifică răspunsul 409 și lista goală. După confirmarea explicită verifică identificatorul și valorile recitite din baza de date. A doua pornește pagina la http://127.0.0.1:3047/ pentru cel mult 15 minute. Poți indica executabilul cu -Deno. Enter în terminal închide proba. La ieșire se elimină containerul temporar și fișierele extrase.

1. Alege profilul. Pentru Antrenor memorează locația Test înainte de exemplu.
2. Folosește exemplul exact din pagină. Alege a doua variantă și coperta de test.
3. La Club scrie „Avans între 20 și 30%”, apoi „Mai bine avans 25%”. La Antrenor scrie „Între 15 și 20 lei”, apoi „Schimbă prețul la 15,50 lei”, apoi „Mai bine la 6 și un sfert seara”. Verifică ora 18:00 după prima modificare și 18:15 după a doua.
4. Apasă „Verifică oferta”, apoi „Anulează”. Lista ofertelor trebuie să fie goală într-o sesiune nouă. Verifică din nou și confirmă salvarea.
5. Reîncarcă pagina, alege același profil, apoi „Oferte salvate” și „Redeschide”. Verifică avansul sau prețul și ora. Încearcă „Uită locația”.

Identitățile, răspunsul inițial cu variante, sportul, consumul de test și destinația copertei sunt simulate. Interpretul primește răspunsuri sintetice independente pentru replicile exacte din probă. Perioada și tarifele pe categorii provin direct din exemplele structurate. Nu se deduc din text. Selecția temporară folosește SQLite. Salvarea și recitirea folosesc PostgreSQL fără rețea. Nu există furnizor de model, tarifare, publicare, galerie sau PDF în această probă. Serverul este doar pentru calculatorul local, fără autentificare reală.
