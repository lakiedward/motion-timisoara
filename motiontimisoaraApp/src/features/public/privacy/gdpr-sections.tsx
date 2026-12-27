import { Link } from 'react-router-dom'
import {
  Archive,
  Baby,
  Building2,
  Cookie,
  Database,
  Scale,
  ShieldCheck,
  UserCheck,
} from 'lucide-react'

import type { LegalSection } from '../legal/LegalPage'
import { REJECTED_SCAN_DAYS } from '@/features/coach/attendance/stored/scan-retention'
import { PRIVACY_EMAIL } from '../legal/operator'
import { OperatorDetails } from './OperatorDetails'
import { linkClass, listClass } from './privacy-styles'

export const GDPR_SECTIONS: LegalSection[] = [
  {
    id: 'operator',
    surfaceKey: 'manual:section:cine-raspunde-de-datele-tale:5fc8f60c-8192-400e-b205-9db26f2fb0c2',
    title: 'Cine răspunde de datele tale',
    icon: Building2,
    body: (
      <>
        <p>
          Operatorul datelor din contul tău, din înscrieri și din plăți este firma care
          administrează Motion România:
        </p>
        <OperatorDetails />
        <p>
          Clubul sau antrenorul care organizează cursul, activitatea ori tabăra decide ce date îi
          trebuie pentru ea, de exemplu fișa de sănătate în tabără, și răspunde de felul în care le
          folosește acolo.
        </p>
        <p>
          Clubul sau antrenorul folosește datele copilului doar pentru activitatea la care e
          înscris, nu le copiază în alte sisteme decât dacă e nevoie pentru siguranța copilului și
          nu le păstrează după încheierea activității decât cât cere legea.
        </p>
        <p>
          Aplicația mobilă Motion România este publicată în Google Play de Romcad Design Inc. (New
          York, SUA), în numele operatorului de mai sus. Romcad Design Inc. nu are acces la datele
          din contul tău, din înscrieri sau din plăți; Google Play îi arată doar statistici agregate
          despre instalări și erori ale aplicației.
        </p>
      </>
    ),
  },
  {
    id: 'date-colectate',
    surfaceKey: 'manual:section:ce-date-colectam:4a5d3f5e-7ddf-48ca-880b-a4a2ef696842',
    title: 'Ce date colectăm',
    icon: Database,
    body: (
      <ul className={listClass}>
        <li>
          <strong>Contul tău:</strong> nume, email, telefon, rolul (părinte, club, antrenor) și,
          dacă alegi, conectarea cu Google.
        </li>
        <li>
          <strong>Copiii:</strong> nume, data nașterii, nivel, mărime tricou, dacă știe să înoate,
          persoane de contact pentru urgențe, cine poate ridica copilul, poza și acordul foto.
          Opțional și doar cu acordul tău separat: date de sănătate (alergii, afecțiuni și
          medicație, restricții alimentare). Păstrăm data la care ai dat sau ai retras acordurile.
        </li>
        <li>
          <strong>Înscrieri și prezență:</strong> la ce e înscris copilul, ședințele folosite,
          prezența, scanările codului QR și sosirea sau plecarea din tabără.
        </li>
        <li>
          <strong>Plăți:</strong> suma, metoda, starea plății și datele de facturare (nume, email,
          adresă). La plata cu cardul păstrăm marca și ultimele patru cifre ale cardului, ca să
          recunoaștem plata. Nu păstrăm numărul complet, data expirării sau codul CVC.
        </li>
        <li>
          <strong>Cluburi și antrenori:</strong> profilul public, datele firmei, contul bancar
          pentru încasări și locațiile.
        </li>
        <li>
          <strong>Facturare pentru cluburi și antrenori:</strong> numele sau denumirea, CUI dacă ai
          firmă sau PFA, adresa de facturare, planul ales, perioadele și starea plății, facturile
          emise și versiunea termenilor acceptată. La plata cu cardul păstrăm marca și ultimele
          patru cifre ale cardului. Nu păstrăm numărul complet, data expirării sau codul CVC.
        </li>
        <li>
          <strong>Mesaje, recenzii și păreri:</strong> ce trimiți prin formularul de contact,
          anunțurile, notele sau comentariile lăsate antrenorilor și cursurilor, și părerile despre
          tabere și cursuri (nota de la 1 la 5, răspunsurile scrise și, la tabere, dacă ai recomanda
          tabăra). Părerile nu sunt publice. Te rugăm să nu scrii în ele numele copilului sau date
          despre sănătate.
        </li>
        <li>
          <strong>Asistentul Moti (pentru antrenori și cluburi):</strong> mesajul scris, ecranul pe
          care ești și, când pregătești o ofertă, detaliile ei. Nu includem intenționat textul
          conversației în baza de date sau în jurnalele aplicației; el stă în memoria paginii cât
          folosești panoul. Nu scrie nume de copii sau părinți, date de contact private, adrese de
          acasă ori date de sănătate. Pentru funcționarea și limitarea apelurilor AI către OpenAI
          păstrăm în baza de date: un total lunar agregat (lună, plafon, cost și număr de cereri), o
          evidență a apelurilor fără ID de cont și fără text (lună, sumă rezervată și efectivă,
          stare, ore) și un contor temporar per cont pentru limita zilnică și pe minut. Când
          confirmi crearea unei oferte, trimitem la server datele din rezumat, identificatorul
          contului, rolul și un cod al cererii (titlu, descriere, locație, sport, antrenorul ales,
          program, locuri, prețuri, interval de vârstă și regulament, după ofertă). Pentru tabără
          trimitem și coperta aleasă și o amprentă digitală a fișierului; folosește o poză pe care
          ai dreptul să o publici, fără copii identificabili. Cererea de salvare nu conține
          istoricul conversației. Ce scrii în descriere sau în regulament poate apărea în ofertă.
          Pentru a recunoaște o cerere repetată, păstrăm separat codurile contului, cererii și
          ofertei, o amprentă digitală calculată din rol și datele trimise și un marcaj despre
          pregătirea copertei (fără textul conversației).
        </li>
        <li>
          <strong>Asistenți AI conectați (pentru antrenori și cluburi):</strong> ce asistent ai
          conectat, când, și un jurnal fără conținutul modificărilor făcute de el în contul tău.
          Jurnalul arată ce acțiune a făcut și asupra cărui element, dacă este înregistrat.
        </li>
        <li>
          <strong>Date tehnice:</strong> adresa IP la vizitarea site-ului, identificatorul
          telefonului pentru notificări, jurnalele de securitate și jurnalul acțiunilor
          administratorilor (cine a schimbat ce și când, fără valorile schimbate; la rambursări, și
          suma și tipul rambursării, fără motivul ei).
        </li>
      </ul>
    ),
  },
  {
    id: 'scop-si-temei',
    surfaceKey:
      'manual:section:de-ce-le-folosim-si-pe-ce-temei:8b18dfc5-abf3-4a95-b34f-48db10699f07',
    title: 'De ce le folosim și pe ce temei',
    icon: Scale,
    body: (
      <ul className={listClass}>
        <li>
          <strong>Cont, înscriere și prezență:</strong> ca să-ți oferim serviciul pe care l-ai cerut
          (contract, art. 6 alin. 1 lit. b din GDPR).
        </li>
        <li>
          <strong>Plăți și facturi:</strong> pentru încasare, inclusiv facturarea clubului sau a
          antrenorului (contract), și pentru evidența cerută de legea contabilă și fiscală
          (obligație legală, art. 6 alin. 1 lit. c).
        </li>
        <li>
          <strong>Datele de sănătate ale copilului:</strong> ca organizatorul să-l țină în
          siguranță, doar dacă bifezi acordul separat din profilul copilului (consimțământ explicit,
          art. 9 alin. 2 lit. a). Fără acord nu le păstrăm, iar copilul se poate înscrie la fel. Îl
          retragi oricând din profilul copilului; atunci datele se șterg. Într-o urgență medicală
          organizatorul le poate transmite medicilor (interese vitale, art. 9 alin. 2 lit. c).
        </li>
        <li>
          <strong>Poze și filmări cu copilul:</strong> doar cu acordul foto dat în profilul
          copilului (consimțământ, art. 6 alin. 1 lit. a). Cu acordul dat, organizatorul poate
          publica poze de la antrenamente și tabere în aplicație și pe paginile ofertelor lui.
          Refuzul nu afectează înscrierea.
        </li>
        <li>
          <strong>Notificări pe telefon:</strong> doar după ce le permiți din aplicație și din
          setările telefonului.
        </li>
        <li>
          <strong>Securitate și prevenirea abuzurilor:</strong> jurnale tehnice și verificări de
          acces (interes legitim, art. 6 alin. 1 lit. f).
        </li>
        <li>
          <strong>Părerile despre tabere și cursuri:</strong> ca organizatorul să-și îmbunătățească
          activitatea (interes legitim, art. 6 alin. 1 lit. f). Răspunsul e opțional; poți alege „Nu
          acum”.
        </li>
        <li>
          <strong>Moti:</strong> folosim datele ca să răspundem la întrebările tale despre aplicație
          și ca să pregătim, salvăm sau publicăm oferta la cererea ta (executarea contractului, art.
          6 alin. 1 lit. b din GDPR). Limitarea apelurilor, controlul bugetului AI și recunoașterea
          cererilor repetate au scopul de a preveni abuzurile, costurile necontrolate și dublurile
          (interes legitim, art. 6 alin. 1 lit. f din GDPR).
        </li>
        <li>
          <strong>Asistenții AI conectați:</strong> îi folosim ca să te ajute în panou, doar când îi
          conectezi și îi folosești tu (contract, art. 6 alin. 1 lit. b din GDPR).
        </li>
        <li>
          <strong>Jurnalul acțiunilor administratorilor:</strong> ca să putem arăta cine a schimbat
          ceva în cont (interes legitim, art. 6 alin. 1 lit. f).
        </li>
      </ul>
    ),
  },
  {
    id: 'datele-copiilor',
    surfaceKey: 'manual:section:datele-copiilor:1520e5fc-5335-4ff8-b47b-9479894f0d44',
    title: 'Datele copiilor',
    icon: Baby,
    body: (
      <>
        <p>
          Copiii nu își fac cont. Părintele creează profilul copilului, completează datele și dă
          acordurile în numele lui; un copil sub 16 ani nu poate consimți singur la servicii online
          (art. 8 din GDPR și Legea 190/2018).
        </p>
        <ul className={listClass}>
          <li>
            Datele de sănătate sunt opționale și cer acordul tău separat. Completează doar ce
            trebuie să știe organizatorul. Organizatorul le vede doar cât timp copilul e înscris la
            el.
          </li>
          <li>
            Profilul copilului îl văd părintele, clubul și antrenorul ofertelor la care e înscris,
            plus administratorii platformei pentru suport.
          </li>
          <li>
            Acordul foto îl poți schimba oricând din profilul copilului; retragerea nu afectează ce
            s-a publicat legal înainte de ea.
          </li>
          <li>
            Dacă un antrenor sau club își conectează un asistent AI, acesta poate vedea, pentru
            copiii înscriși la ofertele lui: numele, vârsta, prezența, ședințele rămase și, la
            plățile cash, suma și starea plății. Nu vede datele de sănătate, contactele de urgență,
            datele părinților sau pozele de profil ale copiilor.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: 'furnizori-si-control',
    surfaceKey: 'manual:section:furnizori-si-control:aed33303-6848-4493-aaa5-e80de40b862e',
    title: 'Cui transmitem datele',
    icon: ShieldCheck,
    body: (
      <>
        <p>Folosim acești furnizori, fiecare doar pentru ce are nevoie să facă pentru noi:</p>
        <ul className={listClass}>
          <li>
            <strong>Supabase:</strong> contul, datele aplicației și actualizările live.
            Actualizările live nu conțin coordonate; infrastructura poate păstra temporar
            identificatorul canalului și ora evenimentului. Folosim Supabase și pentru a prelucra
            cererea de salvare, a păstra ofertele, copertele și evidențele de buget/limită și a
            recunoaște cererile repetate. Până la publicarea taberei, coperta încărcată prin Moti
            stă în stocare privată (moti-covers) și nu este accesibilă publicului.
          </li>
          <li>
            <strong>Stripe:</strong> plățile cu cardul, inclusiv plata clubului sau a antrenorului
            către platformă. Numărul complet al cardului ajunge doar la Stripe. Stripe păstrează
            datele scrise în pagina lui de plată, de exemplu emailul, după regulile lui.
          </li>
          <li>
            <strong>Programul de facturare al operatorului și ANAF:</strong> primesc datele de pe
            factură, iar ANAF le primește prin sistemul e-Factura, când legea cere.
          </li>
          <li>
            <strong>Google:</strong> conectarea cu contul Google, dacă o alegi, și notificările pe
            telefon (pe iPhone, livrate prin Apple).
          </li>
          <li>
            <strong>Netlify:</strong> găzduirea site-ului, care primește adresa IP la fiecare
            vizită.
          </li>
          <li>
            <strong>Resend:</strong> trimite emailurile Motion România, de exemplu răspunsurile la
            formularul de contact, emailurile despre abonament și reamintirile despre datele de
            sănătate. Primește adresa de email, numele și textul emailului, fără date de sănătate.
          </li>
          <li>
            <strong>CARTO, OpenStreetMap și Photon:</strong> harta și căutarea adreselor. Încărcarea
            hărții le transmite adresa IP și zona de hartă cerută; căutarea le transmite textul
            căutat.
          </li>
          <li>
            <strong>OpenAI:</strong> este furnizorul funcțiilor cu inteligență artificială ale
            asistentului Moti. Acum aceste funcții sunt oprite: mesajele scrise în Moti sunt
            prelucrate de Motion și nu ajung la OpenAI. Dacă le pornim din nou, actualizăm înainte
            această politică. Întrebările trimise înainte de oprire pot fi păstrate de OpenAI pentru
            securitate, de regulă cel mult 30 de zile, sau mai mult dacă legea o cere ori pentru a
            preveni un abuz.
          </li>
          <li>
            <strong>Asistentul AI ales de tine:</strong> dacă un antrenor sau club își conectează un
            asistent AI (de exemplu ChatGPT sau Claude), acel asistent primește datele contului de
            care are nevoie pentru ce îi ceri, inclusiv numele, vârsta și prezența copiilor înscriși
            la ofertele acelui antrenor sau club. Furnizorul asistentului e ales de antrenor sau
            club și prelucrează datele după contractul lui cu acesta. Accesul se poate opri oricând
            din profilul de antrenor sau club, la „Asistenți conectați”.
            <p>
              Acum asistenții conectați nu pot vedea sau modifica notificările tale. Dacă pornim
              această funcție, actualizăm înainte această politică.
            </p>
          </li>
        </ul>
        <p>
          <strong>Ce vede publicul.</strong> La curs sau activitate, confirmarea „Creează” salvează
          o ciornă inactivă, care nu apare în lista publică. O pot vedea antrenorul indicat,
          proprietarul activ al clubului asociat și administratorii Motion (iar pentru cursuri, și
          părintele unui copil înscris în curs). La tabără, confirmarea „Creează și publică” face
          tabăra publică imediat după salvare, împreună cu coperta și detaliile ei. Verifică
          rezumatul și poza înainte de confirmare.
        </p>
        <p>
          Clubul sau antrenorul la care înscrii copilul primește datele înscrierii și ale copilului
          de care are nevoie la activitate. Administratorii platformei le văd doar pentru suport și
          siguranță. Nu vindem date și nu le folosim pentru reclame.
        </p>
        <p>
          Părerile despre tabere și cursuri le văd, cu numele tău, organizatorul ofertei (clubul
          sau, la ofertele fără club, antrenorul care le organizează) și administratorii platformei.
          Antrenorul alocat unui curs de club și antrenorii acceptați în echipa taberei văd nota și
          răspunsurile, fără numele tău. Din ce scrii, un antrenor își poate da totuși seama cine
          ești.
        </p>
        <p>
          Unii furnizori pot prelucra date în afara Uniunii Europene, de exemplu în SUA. Printre ei
          sunt OpenAI, Resend și, dacă îi conectezi, furnizorul asistentului AI ales. Atunci
          transferul se face cu garanțiile cerute de GDPR: clauzele contractuale standard ale
          Comisiei Europene sau, acolo unde este aplicabilă și verificată, decizia de adecvare
          pentru cadrul UE–SUA privind protecția datelor.
        </p>
      </>
    ),
  },
  {
    id: 'durata-pastrarii',
    surfaceKey: 'manual:section:cat-timp-pastram-datele:badb15fa-bf1e-4d70-a0ef-e0b6b74f01b3',
    title: 'Cât timp păstrăm datele',
    icon: Archive,
    body: (
      <>
        <ul className={listClass}>
          <li>
            <strong>Contul și profilurile copiilor:</strong> cât timp ai cont. Un profil de copil îl
            poți șterge din cont dacă nu are plăți, plăți cu cardul începute, restituiri, prezență,
            sosire la tabără sau rezultate la concursuri. Dacă are, scrie-ne din{' '}
            <Link className={linkClass} to="/contact">
              pagina de contact
            </Link>{' '}
            ca să îi ștergem datele personale; îți răspundem în cel mult o lună. Contul întreg îl
            ștergi din Profilul meu, cu pașii de pe{' '}
            <Link className={linkClass} to="/stergere-cont">
              pagina de ștergere a contului
            </Link>
            .
          </li>
          <li>
            <strong>Înscrieri și prezență:</strong> cât timp ai cont, ca să vezi istoricul și
            ședințele rămase. După ștergerea contului pot rămâne, fără numele tău sau al copilului,
            înscrierile, prezența, sosirea și plecarea din tabără și rezultatele la concursuri. Din
            data nașterii copilului rămâne doar anul. La concursuri rămâne și vârsta de la
            înscriere, iar data nașterii adultului înscris se șterge. Le folosim ca evidență a
            activității și ca să putem răspunde la o reclamație despre ședințe sau plăți. Nu au încă
            un termen automat de ștergere. Poți cere oricând să le ștergem. Dacă trebuie să păstrăm
            ceva pentru lege, o înscriere activă sau plătită, o participare, o reclamație ori o
            restituire deschisă, îți spunem de ce și până când sau când verificăm din nou.
          </li>
          <li>
            <strong>Dovada că ai acceptat termenii și regulamentul ofertei:</strong> oferta,
            înscrierile, metoda de plată, versiunea sau textul acceptat, data și ora. O păstrăm și
            după ștergerea contului, legată printr-un cod intern, ca să putem dovedi ce s-a acceptat
            dacă apare o reclamație. Nu are încă un termen automat de ștergere. Poți cere oricând să
            o ștergem. O ștergem dacă înscrierea nu mai este activă, nu s-a plătit nimic, nu a
            existat participare și nu există o reclamație, o restituire sau o plată cu cardul
            deschisă. Altfel, îți spunem de ce o păstrăm și până când.
          </li>
          <li>
            <strong>Mesajele din formularul de contact:</strong> numele, emailul, subiectul și
            mesajul scrise de tine. Nu sunt legate de cont, deci rămân și după ștergerea lui. Nu au
            încă un termen automat de ștergere; ne poți cere oricând să le ștergem.
          </li>
          <li>
            <strong>Înregistrările tehnice ale marcării prezenței:</strong> 30 de zile, apoi se
            șterg automat, la curățarea zilnică. Arată contul care a trimis marcarea, când, cu ce
            rezultat și, dacă ai confirmat tu intrarea, câte ședințe au rămas. Conțin și un cod
            tehnic, ca aceeași marcare să nu fie procesată de două ori. Nu conțin numele copilului.
            Prezența în sine rămâne în istoricul înscrierii. Înregistrările tehnice pot rămâne până
            la acest termen și după ce îți ștergi contul.
          </li>
          <li>
            <strong>Plăți și facturi:</strong> cât cere legislația contabilă și fiscală, chiar dacă
            ștergi contul. Pe plățile încasate, inclusiv cele restituite, rămân numele, emailul și
            adresa de facturare, dacă au fost completate.
          </li>
          <li>
            <strong>Plăți cu cardul începute sau eșuate, din care nu s-a încasat nimic:</strong>{' '}
            dacă ștergi contul, cerem oprirea plății la Stripe și păstrăm înregistrarea ei și un
            cont golit, fără numele și emailul tău, ca să putem recunoaște și restitui banii dacă se
            încasează totuși. Nu au încă un termen automat de ștergere. Poți cere oricând să le
            ștergem. Verificăm întâi dacă plata s-a închis la Stripe, dacă s-au încasat bani și dacă
            există o factură, o restituire sau o contestație deschisă, apoi îți spunem ce am șters,
            ce păstrăm și de ce.
          </li>
          <li>
            <strong>Fișierele temporare din anunțuri:</strong> se șterg automat la expirarea lor.
          </li>
          <li>
            <strong>Datele de sănătate ale copilului:</strong> cât timp e valabil acordul tău. Îl
            poți retrage oricând din profilul copilului, iar atunci le ștergem imediat. Le ștergem
            și când se șterge profilul copilului sau contul.
          </li>
          <li>
            <strong>Datele de sănătate salvate înainte de 16 decembrie 2026:</strong> dacă nu ți-ai
            dat încă acordul, le păstrăm cel mult 30 de zile, vizibile doar ție, până le confirmi
            sau le ștergi. Antrenorii nu le văd în acest timp.
          </li>
          <li>
            <strong>Părerile despre tabere și cursuri:</strong> 24 de luni de la trimitere, apoi se
            șterg automat, la curățarea zilnică. Invitațiile de a răspunde se șterg la 24 de luni
            după ce s-au închis. Dacă îți ștergi contul mai devreme, se șterg atunci.
          </li>
          <li>
            <strong>Jurnalul asistenților AI conectați și jurnalul administratorilor:</strong> cât
            timp există contul, ca dovadă a modificărilor și pentru securitate.
          </li>
          <li>
            <strong>Jurnalele de autentificare:</strong> cel mult 7 zile, pentru securitate. Pot
            conține emailul, data și tipul acțiunii, de exemplu conectarea sau schimbarea parolei.
            Se șterg automat la termen, și dacă ți-ai șters contul între timp.
          </li>
          <li>
            <strong>Conversația cu Moti:</strong> pe site, conversația rămâne în memoria paginii
            până la reîncărcarea aplicației ori schimbarea contului sau a rolului activ. Cel mult 30
            de schimburi din fluxul de creare rămân vizibile și după închiderea panoului ori
            anularea pregătirii ofertei. Datele din oferta salvată se păstrează separat de
            conversație.
          </li>
          <li>
            <strong>Contoare de limită și cost AI:</strong> totalul lunar agregat rămâne ca evidență
            lunară de buget, fără ID de cont sau mesaje. Evidența apelurilor individuale, fără ID de
            cont și fără text, se șterge oportunist la o rezervare ulterioară după 100 de zile de la
            închidere, nu la o oră zilnică garantată. Contorul per cont pentru limita zilnică și pe
            minut se șterge oportunist la o rezervare ulterioară după ce ziua a expirat și imediat
            la ștergerea contului.
          </li>
          <li>
            <strong>Oferte și coperte Moti:</strong> coperțile asociate taberelor rămân cât timp
            sunt legate de tabără. O poză nefolosită, fără rezervare activă, devine eligibilă pentru
            curățarea zilnică (cel mult 5 loturi a câte 100 de fișiere per rulare) după mai mult de
            25 de ore de la încărcare, fără oră garantată. Aceleași reguli se aplică și pentru
            conturi dezactivate.
          </li>
          <li>
            <strong>Reluarea salvării și evidențele cererii:</strong> codul cererii este valabil 24
            de ore de la emiterea rezumatului complet. Dacă opțiunea de reîncercare apare, poți
            relua aceeași cerere în acest interval; dacă închizi fila, este posibil să pierzi
            opțiunea, așa că verifică lista ofertelor înainte de a începe alta. După expirarea celor
            24 de ore, chitanța cererii și rezervarea temporară a pozei intră la curățarea zilnică,
            inclusiv pentru conturi dezactivate. Expirarea codului nu șterge oferta salvată sau
            coperta asociată.
          </li>
          <li>
            <strong>Linkurile de încărcare a pozelor:</strong> expiră după 30 de minute.
          </li>
        </ul>
        <p>
          Copiile de siguranță și celelalte jurnale tehnice ale furnizorilor au propriile termene de
          păstrare, așa că datele șterse din cont dispar din ele mai târziu.
        </p>
      </>
    ),
  },
  {
    id: 'drepturile-tale',
    surfaceKey: 'manual:section:drepturile-tale:c1523f4b-9f6e-4b58-8cd2-c7c65a851030',
    title: 'Drepturile tale',
    icon: UserCheck,
    body: (
      <>
        <p>
          Ai dreptul să afli ce date avem despre tine și copiii tăi, să le corectezi, să ceri
          ștergerea sau restricționarea lor, să le primești într-un format portabil, să te opui
          prelucrării bazate pe interes legitim și să retragi oricând un acord dat. Retragerea nu
          afectează ce s-a făcut legal înainte de ea. Nu luăm decizii automate care să aibă efecte
          juridice asupra ta.
        </p>
        <p>
          Scrie-ne la{' '}
          <a className={linkClass} href={`mailto:${PRIVACY_EMAIL}`}>
            {PRIVACY_EMAIL}
          </a>{' '}
          sau prin{' '}
          <Link className={linkClass} to="/contact">
            pagina de contact
          </Link>
          . Îți răspundem în cel mult o lună.
        </p>
        <p>
          Dacă nu ești mulțumit de răspuns, poți depune o plângere la Autoritatea Națională de
          Supraveghere a Prelucrării Datelor cu Caracter Personal (ANSPDCP), B-dul G-ral. Gheorghe
          Magheru 28-30, sector 1, București,{' '}
          <a
            className={linkClass}
            href="https://www.dataprotection.ro"
            target="_blank"
            rel="noreferrer"
          >
            dataprotection.ro
          </a>
          .
        </p>
      </>
    ),
  },
  {
    id: 'cookie-uri',
    surfaceKey: 'manual:section:cookie-uri-si-stocare-locala:de41365d-619a-4d40-ac89-d02f9c38e69d',
    title: 'Cookie-uri și stocare locală',
    icon: Cookie,
    body: (
      <p>
        Nu folosim cookie-uri de reclamă sau de statistică. În browser păstrăm doar ce e necesar ca
        site-ul să funcționeze: sesiunea de autentificare, tema aleasă (luminoasă sau întunecată),
        identificatorul pentru notificări, dacă le-ai permis, iar pentru antrenori și ecranul ales,
        codul de invitație, valabil 10 minute, și scanările de prezență. Scanările netrimise rămân
        până se trimit. Cele confirmate se șterg la ieșirea din cont sau la prima deschidere în altă
        zi, iar cele respinse după cel mult {REJECTED_SCAN_DAYS} de zile, la prima deschidere. De
        aceea nu îți cerem acordul pentru ele. Harta încarcă imagini de la CARTO, care primește
        adresa IP.
      </p>
    ),
  },
]
