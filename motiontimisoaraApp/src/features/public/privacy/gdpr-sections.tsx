import { Link } from 'react-router-dom'
import {
  Archive,
  Baby,
  Bell,
  Building2,
  Cookie,
  Database,
  Scale,
  ShieldCheck,
  UserCheck,
} from 'lucide-react'

import type { LegalSection } from '../legal/LegalPage'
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
          adresă). Datele cardului ajung doar la Stripe, nu la noi.
        </li>
        <li>
          <strong>Cluburi și antrenori:</strong> profilul public, datele firmei, contul bancar
          pentru încasări și locațiile.
        </li>
        <li>
          <strong>Facturare pentru cluburi și antrenori:</strong> numele sau denumirea, CUI dacă ai
          firmă sau PFA, adresa de facturare, planul ales, perioadele și starea plății, facturile
          emise și versiunea termenilor acceptată. Datele cardului ajung doar la Stripe.
        </li>
        <li>
          <strong>Mesaje, recenzii și păreri:</strong> ce trimiți prin formularul de contact,
          anunțurile, notele sau comentariile lăsate antrenorilor și cursurilor, și părerile despre
          tabere și cursuri (nota de la 1 la 5 și răspunsurile scrise). Părerile le vede doar
          organizatorul și administratorii, nu sunt publice și nu conțin numele copilului.
        </li>
        <li>
          <strong>Asistentul Moti (pentru antrenori și cluburi):</strong> întrebarea scrisă și
          ecranul pe care ești. Nu păstrăm textul întrebărilor; păstrăm doar câte întrebări ai pus,
          ca să limităm folosirea.
        </li>
        <li>
          <strong>Asistenți AI conectați (pentru antrenori și cluburi):</strong> ce asistent ai
          conectat, când, și un jurnal cu fiecare modificare făcută de el în contul tău (ce acțiune
          și asupra cărui element, fără conținut).
        </li>
        <li>
          <strong>Date tehnice:</strong> adresa IP la vizitarea site-ului, identificatorul
          telefonului pentru notificări, datele de notificare și livrare descrise mai jos, jurnalele
          de securitate și jurnalul acțiunilor administratorilor (cine a schimbat ce și când, fără
          valorile schimbate; la rambursări, și suma și tipul rambursării, fără motivul ei).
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
          <strong>Notificări în aplicația Android:</strong> doar după ce le permiți din aplicație și
          din setările telefonului.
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
          <strong>Asistentul Moti și asistenții AI conectați:</strong> ca să te ajute în panou, doar
          când îi folosești sau îi conectezi tu (contract, art. 6 alin. 1 lit. b).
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
            copiii înscriși la ofertele lui: numele, vârsta sau data nașterii, prezența, ședințele
            rămase și, la plățile cash, suma și starea plății. Nu vede datele de sănătate,
            contactele de urgență, datele părinților sau pozele de profil ale copiilor.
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
            identificatorul canalului și ora evenimentului.
          </li>
          <li>
            <strong>Stripe:</strong> plățile cu cardul, inclusiv plata clubului sau a antrenorului
            către platformă. Datele cardului ajung doar la Stripe.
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
            <strong>OpenAI:</strong> răspunde la întrebările puse asistentului Moti de antrenori și
            cluburi. Primește doar întrebarea, ecranul și ghidurile panoului, nu datele din cont.
            Cererea nu e salvată pentru antrenarea modelelor; furnizorul o poate păstra temporar
            pentru securitate, după regulile lui. Moti refuză întrebările care par să conțină date
            personale (CNP, telefon, email, card, numele copiilor).
          </li>
          <li>
            <strong>Asistentul AI ales de tine:</strong> dacă un antrenor sau club își conectează un
            asistent AI (de exemplu ChatGPT sau Claude), acel asistent primește datele contului de
            care are nevoie pentru ce îi ceri, inclusiv numele, vârsta sau data nașterii și prezența
            copiilor înscriși la ofertele acelui antrenor sau club. Furnizorul asistentului e ales
            de antrenor sau club și prelucrează datele după contractul lui cu acesta. Accesul se
            poate opri oricând din profilul de antrenor sau club, la „Asistenți conectați”.
          </li>
        </ul>
        <p>
          Clubul sau antrenorul la care înscrii copilul primește datele înscrierii și ale copilului
          de care are nevoie la activitate. Administratorii platformei le văd doar pentru suport și
          siguranță. Nu vindem date și nu le folosim pentru reclame.
        </p>
        <p>
          Unii furnizori pot prelucra date în afara Uniunii Europene, de exemplu în SUA. Printre ei
          sunt OpenAI, Resend și, dacă îi conectezi, furnizorul asistentului AI ales. Atunci
          transferul se face cu garanțiile cerute de GDPR: decizia de adecvare pentru cadrul UE–SUA
          privind protecția datelor sau clauzele contractuale standard ale Comisiei Europene.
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
            poți șterge oricând din cont, iar contul întreg din Profilul meu, cu pașii de pe{' '}
            <Link className={linkClass} to="/stergere-cont">
              pagina de ștergere a contului
            </Link>
            .
          </li>
          <li>
            <strong>Înscrieri și prezență:</strong> cât timp ai cont, ca să vezi istoricul și
            ședințele rămase.
          </li>
          <li>
            <strong>Plăți și facturi:</strong> cât cere legislația contabilă și fiscală, chiar dacă
            ștergi contul.
          </li>
          <li>
            <strong>Fișierele temporare din anunțuri:</strong> se șterg automat la expirarea lor.
          </li>
          <li>
            <strong>Datele de sănătate ale copilului:</strong> cât timp e valabil acordul tău. Le
            ștergem imediat când îl retragi sau ștergi profilul copilului ori contul.
          </li>
          <li>
            <strong>Datele de sănătate salvate înainte de 16 decembrie 2026:</strong> dacă nu ți-ai
            dat încă acordul, le păstrăm cel mult 30 de zile, vizibile doar ție, până le confirmi
            sau le ștergi. Antrenorii nu le văd în acest timp.
          </li>
          <li>
            <strong>Părerile despre tabere și cursuri:</strong> cât timp ai cont. La ștergerea
            contului se șterg.
          </li>
          <li>
            <strong>Jurnalul asistenților AI conectați și jurnalul administratorilor:</strong> cât
            timp există contul, ca dovadă a modificărilor și pentru securitate.
          </li>
          <li>
            <strong>Linkurile de încărcare a pozelor:</strong> expiră după 30 de minute.
          </li>
        </ul>
        <p>
          Copiile de siguranță ale furnizorilor se rotesc după termenele lor, așa că o ștergere
          ajunge în ele cu întârziere.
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
    id: 'centru-notificari',
    title: 'Centrul de notificări',
    icon: Bell,
    body: (
      <>
        <p>
          În cont găsești actualizări de serviciu din ultimele 30 de zile, chiar dacă nu activezi
          alertele în browser. În funcție de rol, poți primi, de exemplu,
        </p>
        <ul className={listClass}>
          <li>
            ca părinte, actualizări despre înscrieri, anulări, program, anunțuri, prezență, ședințe
            rămase, plăți și rambursări sau invitații de a lăsa o părere
          </li>
          <li>ca antrenor, actualizări despre înscrieri, retrageri și păreri</li>
          <li>
            ca reprezentant al clubului, actualizări despre înscrieri, retrageri și schimbări în
            echipa de antrenori
          </li>
          <li>ca administrator, solicitări de aprobare a cluburilor.</li>
        </ul>
        <p>
          Folosim date din activitatea de pe platformă ca să îți arătăm ce s-a schimbat între
          vizite. Pentru fiecare notificare păstrăm contul destinatar, rolul, tipul actualizării,
          identificatori interni care fac legătura cu evenimentul, data și ora creării și, dacă ai
          citit-o, momentul citirii. Istoricul nu copiază numele copiilor, datele de sănătate,
          sumele sau textul anunțurilor și al părerilor.
        </p>
        <p>
          Avem un interes legitim să te ajutăm să regăsești schimbările relevante pe durata unui
          ciclu lunar de activitate și să deosebești actualizările noi de cele deja citite (art. 6
          alin. 1 lit. f din RGPD). Folosim centrul pentru informații de serviciu, fără publicitate.
        </p>
        <p>
          Fiecare notificare dispare din centru la 30 de zile de la creare, indiferent când o
          citești. Ștergem înregistrările expirate la următoarea curățare, programată în fiecare
          oră. La schimbarea rolului sau la ștergerea contului, ștergem imediat istoricul aferent
          acelui cont. Datele de bază, cum sunt evidențele plăților, au propriile termene de
          păstrare.
        </p>
      </>
    ),
  },
  {
    id: 'opozitie-notificari',
    title: 'Dreptul tău la opoziție față de păstrarea istoricului',
    icon: Bell,
    body: (
      <>
        <p>
          Te poți opune oricând păstrării istoricului, din motive legate de situația ta particulară.
          Scrie-ne la{' '}
          <a className={linkClass} href={`mailto:${PRIVACY_EMAIL}`}>
            {PRIVACY_EMAIL}
          </a>
          . Vom înceta prelucrarea, cu excepția cazului în care demonstrăm motive legitime și
          imperioase care prevalează asupra intereselor, drepturilor și libertăților tale sau avem
          nevoie de date pentru constatarea, exercitarea ori apărarea unui drept în instanță.
          Oprirea alertelor din browser nu șterge istoricul.
        </p>
        <p>
          Dacă admitem integral opoziția, ștergem istoricul, oprim adăugarea de notificări și
          revocăm alertele web. Alertele deja transmise pot rămâne vizibile. Ca să respectăm
          opoziția și după o schimbare de rol, folosim o listă de excludere.
        </p>
        <p>
          Păstrăm pe această listă doar identificatorul profilului, până la ștergerea contului sau
          până când punem în aplicare o cerere expresă de reluare, dacă aceasta intervine mai
          devreme. Păstrăm acest identificator pentru a ne îndeplini obligația legală de a respecta
          opoziția ta (art. 6 alin. 1 lit. c și art. 21 din RGPD). Cererea singură nu reactivează
          istoricul. Dacă reluăm istoricul la cererea ta, vor apărea doar notificări pentru
          evenimente noi. Pentru alertele web este necesar un acord nou.
        </p>
      </>
    ),
  },
  {
    id: 'alerte-browser',
    title: 'Alerte opționale în browser',
    icon: Bell,
    body: (
      <>
        <p>
          Trimitem alerte numai dacă alegi să le activezi în Motion pentru browserul folosit și
          browserul le permite. Ne bazăm pe acordul tău (art. 6 alin. 1 lit. a din RGPD). Pentru
          noile categorii de alerte cerem o activare nouă, chiar dacă ai permis anterior notificări
          în browser.
        </p>
        <p>
          Păstrăm preferința contului, identificatorii instalării, sesiunii și asocierii browserului
          cu contul, rolul, versiunea acordului și data activării. Pentru livrare folosim adresa
          tehnică a abonamentului și cheile de criptare. Înregistrăm încercările de livrare,
          momentul și rezultatul lor, inclusiv eventuale coduri de eroare.
        </p>
        <p>
          Poți retrage acordul oricând, fără să pierzi accesul la centru. În Motion, deschide
          „Notificări”, apoi „Setări de notificare”. Apasă „Dezactivează notificările” pentru a opri
          alertele contului pe toate dispozitivele. În setările browserului poți bloca notificările
          site-ului doar în acel browser. Retragerea nu afectează prelucrarea anterioară. O alertă
          deja transmisă poate rămâne vizibilă. Pe un dispozitiv comun, deconectează-te după
          utilizare și închide alertele afișate.
        </p>
        <p>
          Păstrăm preferința curentă până o schimbi sau ștergi contul. Când revocăm asocierea cu
          browserul, inclusiv la schimbarea rolului, eliminăm adresa de livrare și cheile din
          înregistrarea respectivă. O asociere fără actualizări timp de 30 de zile nu mai poate
          primi alerte. Curățăm periodic înregistrările de asociere după 30 de zile de la ultima
          actualizare și evidențele separate ale revocărilor după 30 de zile de la creare. La
          ștergerea contului eliminăm preferința și asocierile sale.
        </p>
        <p>
          Încercăm să livrăm o alertă cel mult o oră de la crearea ei. Ștergem evidența livrării din
          Motion când eliminăm notificarea aferentă sau asocierea cu browserul, oricare intervine
          mai întâi.
        </p>
      </>
    ),
  },
  {
    id: 'livrare-alerte',
    title: 'Cine ajută la livrare',
    icon: Bell,
    body: (
      <>
        <p>
          Folosim Supabase pentru istoricul și gestionarea alertelor. În funcție de browser, mesajul
          criptat trece prin serviciul de notificări al Google, Mozilla, Apple sau Microsoft.
          Serviciul folosește adresa tehnică de livrare și poate vedea când se transmite alerta.
          Mesajul afișat este generic și deschide centrul din Motion. Nu includem în alertă nume,
          sume sau detalii despre copii.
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
        Nu folosim cookie-uri de reclamă sau de statistică. În browser păstrăm date pentru sesiunea
        de autentificare și tema aleasă. Dacă activezi alertele, folosim și date tehnice pentru a
        recunoaște instalarea și a gestiona asocierea cu contul. Când Motion oprește alertele în
        acest browser, șterge identificatorul local al instalării. Dacă browserul blochează accesul
        la stocare, identificatorul poate rămâne până ștergi datele site-ului. Identificatorul
        singur nu permite trimiterea alertelor. Harta încarcă imagini de la CARTO, care primește
        adresa IP.
      </p>
    ),
  },
]
