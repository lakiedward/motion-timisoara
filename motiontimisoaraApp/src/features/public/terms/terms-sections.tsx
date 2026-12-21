import { Link } from 'react-router-dom'
import { Baby, Bot, CreditCard, Lock, Mail, MessageSquare, Phone, ShieldCheck } from 'lucide-react'

import { NATIVE_BUILD, webOnly } from '@/lib/store-compliance'

import type { LegalSection } from '../legal/LegalPage'
import { SUBSCRIPTION_TERMS_SECTIONS } from './subscription-terms-sections'

export const TERMS_VERSION = '1.6'
export const TERMS_UPDATED = '19 decembrie 2026'

const linkClass = 'text-primary underline underline-offset-4'
const rowClass =
  'hover:text-primary min-h-touch-target flex w-fit items-center gap-3 rounded-xl underline-offset-4 transition-colors hover:underline'

const ORGANIZER_DATA_SECTION: LegalSection = {
  id: 'datele-copiilor-si-pozele',
  surfaceKey:
    'manual:section:pentru-cluburi-si-antrenori-datele-copiilor-si-pozele:89a61e27-087d-44d5-aaad-befa5177a249',
  icon: Baby,
  title: 'Pentru cluburi și antrenori: datele copiilor și pozele',
  body: (
    <ul className="list-disc space-y-2 pl-5">
      <li>
        Folosești datele copiilor înscriși doar pentru activitatea la care sunt înscriși și le arăți
        doar persoanelor care lucrează cu copilul.
      </li>
      <li>
        Datele de sănătate le folosești doar pentru siguranța copilului și le transmiți doar
        medicilor, într-o urgență.
      </li>
      <li>
        Publici poze sau filmări cu un copil doar dacă părintele a dat acordul foto în profilul
        copilului.
      </li>
      <li>
        Dacă îți conectezi un asistent AI, răspunzi de alegerea lui și de ce faci cu datele pe care
        le primește. Nu îi da date de sănătate sau contacte ale copiilor.
      </li>
      <li>Nu păstrezi copii ale datelor după încheierea activității, decât cât cere legea.</li>
    </ul>
  ),
}

export const TERMS_SECTIONS: LegalSection[] = [
  {
    id: 'inscrieri-si-plati',
    surfaceKey: 'manual:section:inscrieri-si-plati:6373696a-000f-4366-8199-242fc832980c',
    icon: CreditCard,
    title: 'Înscrieri și plăți',
    body: (
      <ul className="list-disc space-y-2 pl-5">
        <li>
          Înainte de plată vezi organizatorul, perioada, prețul total în lei și regulamentul
          ofertei, dacă organizatorul l-a adăugat.
        </li>
        <li>
          Plătești online cu cardul, prin Stripe, sau numerar la organizator, când oferta permite.
          Suma afișată la finalizare este suma finală.
        </li>
        <li>
          Înscrierea devine activă după confirmarea plății online sau, la numerar, după ce
          organizatorul o confirmă. O vezi în contul tău.
        </li>
        <li>
          La taberele cu avans, plata se face în două tranșe. Pentru fiecare participant plătitor,
          organizatorul confirmă separat avansul și restul în numerar. Înscrierea devine activă după
          confirmarea restului.
        </li>
        <li>
          Taberele și activitățile cu dată fixă nu au drept de retragere de 14 zile (OUG 34/2014,
          art. 16 lit. l). Anularea și rambursarea urmează regulamentul ofertei.
        </li>
        <li>
          La cursuri (pe ședințe sau lunare) ai dreptul să te retragi în 14 zile de la plată, fără
          motiv, scriind organizatorului sau nouă. Dacă ceri să înceapă cursul în aceste 14 zile și
          apoi te retragi, plătești doar ședințele deja ținute; restul îți rambursăm în cel mult 14
          zile, pe același card. După 14 zile se aplică regulamentul cursului.
        </li>
        <li>Dacă organizatorul anulează oferta, primești banii înapoi integral.</li>
        <li>
          La rambursarea unei plăți cu cardul primești integral suma rambursată. Comisionul Stripe,
          care nu se returnează, este suportat de antrenorul sau clubul care a primit plata.
        </li>
      </ul>
    ),
  },
  {
    id: 'participare-in-siguranta',
    surfaceKey: 'manual:section:participare-in-siguranta:5f3b78a1-d5c6-46f4-855b-3b76e392b5e9',
    icon: ShieldCheck,
    title: 'Participare în siguranță',
    body: (
      <ul className="list-disc space-y-2 pl-5">
        <li>Cine înscrie un copil confirmă că este părintele sau reprezentantul lui legal.</li>
        <li>
          Datele despre copil trebuie să fie corecte: vârsta, alergiile și problemele de sănătate
          care contează pentru efort.
        </li>
        <li>
          Dacă nu dai acordul pentru datele de sănătate în aplicație, spune-i direct organizatorului
          ce trebuie să știe despre siguranța copilului.
        </li>
        <li>
          Respecți regulamentul organizatorului: programul, echipamentul, predarea și preluarea
          copilului.
        </li>
        <li>
          La tabere, organizatorul cere la sosire avizul epidemiologic de la medicul de familie,
          emis cu cel mult 24 de ore înainte de plecare (72 de ore dacă plecarea e lunea sau după o
          sărbătoare).
        </li>
        <li>
          Organizatorul răspunde de supravegherea copilului și de siguranța activității. Informarea
          despre riscuri nu îl scutește de această răspundere.
        </li>
      </ul>
    ),
  },
  {
    id: 'date-personale',
    surfaceKey: 'manual:section:date-personale:32b69216-f95c-45c7-9b69-c3646e870164',
    icon: Lock,
    title: 'Date personale',
    body: (
      <>
        <p>
          Folosim doar datele necesare contului, înscrierilor și plăților: numele, datele de contact
          și datele copiilor pe care îi înscrii. Organizatorul vede doar copiii înscriși la oferta
          lui. Plata cu cardul este procesată de Stripe. Din datele cardului păstrăm doar marca și
          ultimele patru cifre.
        </p>
        <p>
          La fiecare înscriere păstrăm dovada că ai acceptat acești termeni și regulamentul ofertei:
          contul tău, versiunea termenilor, data și ora.
        </p>
        <p>
          Detaliile despre date sunt în{' '}
          <Link className={linkClass} to="/confidentialitate">
            politica de confidențialitate
          </Link>
          .
        </p>
      </>
    ),
  },
  ...(NATIVE_BUILD ? [] : webOnly([ORGANIZER_DATA_SECTION])),
  {
    id: 'asistenti-ai',
    surfaceKey: 'manual:section:asistenti-ai:5e07826a-766e-469b-b406-0b523c5946d9',
    icon: Bot,
    title: 'Asistenți AI',
    body: (
      <ul className="list-disc space-y-2 pl-5">
        <li>
          <strong>Moti</strong> este un asistent automat, bazat pe inteligență artificială, care îi
          ajută pe antrenori și cluburi să găsească pașii în aplicație. Poate greși: verifică
          înainte să schimbi ceva important. Nu scrie în Moti date personale.
        </li>
        <li>
          <strong>Asistenții AI conectați</strong> (prin conectorul Motion România): antrenorii și
          cluburile pot conecta un asistent AI ales de ei. La conectare vezi ce poate face. Tot ce
          face asistentul în contul tău se consideră făcut de tine și apare în jurnalul contului.
          Poți opri accesul oricând din profilul tău, la „Asistenți conectați”.
        </li>
      </ul>
    ),
  },
  ...(NATIVE_BUILD ? [] : webOnly(SUBSCRIPTION_TERMS_SECTIONS)),
  {
    id: 'contact',
    surfaceKey: 'manual:section:contact:0661474a-434f-46e9-84cd-29bc8015e623',
    icon: MessageSquare,
    title: 'Contact',
    body: (
      <>
        <p>Pentru întrebări despre o înscriere sau despre acești termeni:</p>
        <div className="space-y-1 text-sm">
          <a href="mailto:contact@motionromania.ro" className={rowClass}>
            <Mail className="text-primary size-4" /> contact@motionromania.ro
          </a>
          <a href="tel:+40750420455" className={rowClass}>
            <Phone className="text-primary size-4" /> +40 750 420 455
          </a>
          <Link to="/contact" className={rowClass}>
            <MessageSquare className="text-primary size-4" /> Formularul de contact
          </Link>
        </div>
        <p>
          Reclamațiile ca și consumator le poți adresa și Autorității Naționale pentru Protecția
          Consumatorilor (anpc.ro), inclusiv prin soluționarea alternativă a litigiilor (SAL).
        </p>
      </>
    ),
  },
]

export const TERMS_INTRO_SURFACE_KEY =
  'manual:section:titlu-si-introducere:9037039e-1a2d-4f70-b2df-415930db9cde'

export const TERMS_INTRO =
  'Motion România pune în legătură părinții cu cluburile și antrenorii din Timișoara. Contractul pentru curs, activitate sau tabără se încheie între tine și organizatorul afișat pe pagina ofertei; platforma se ocupă de cont, înscriere și plata online.'
