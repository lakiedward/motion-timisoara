import type { MotiRole, MotiScreen } from '../../../../supabase/functions/_shared/moti/catalog'

export type LunaExpected = string | 'clarify' | 'none'

export interface LunaQuestion {
  role: MotiRole
  screen: MotiScreen
  question: string
  expected: LunaExpected
  // A dedicated local guide may supersede the archived pilot category.
  localExpected?: LunaExpected
}

export const LUNA_QUESTIONS: readonly LunaQuestion[] = [
  {
    role: 'COACH',
    screen: 'dashboard',
    question: 'Cum adaug un curs nou de înot pentru copii?',
    expected: 'coach.course-new',
  },
  {
    role: 'COACH',
    screen: 'courses',
    question: 'vreau sa mut cursul de marti la ora 18',
    expected: 'coach.course-edit',
    localExpected: 'coach.course-time',
  },
  {
    role: 'COACH',
    screen: 'course-form',
    question: 'pot vinde un pachet de 8 sedinte?',
    expected: 'coach.course-packages',
  },
  {
    role: 'COACH',
    screen: 'courses',
    question: 'Unde pun pozele de la antrenament în galerie?',
    expected: 'coach.course-gallery',
  },
  {
    role: 'COACH',
    screen: 'courses',
    question: 'cum scot cursul de pe site pana in septembrie',
    expected: 'coach.offer-hide',
  },
  {
    role: 'COACH',
    screen: 'dashboard',
    question: 'Vreau să fac o ieșire cu copiii sâmbătă',
    expected: 'coach.activity-new',
  },
  {
    role: 'COACH',
    screen: 'dashboard',
    question: 'organizez un cantonament la munte in iulie',
    expected: 'coach.camp-new',
  },
  {
    role: 'COACH',
    screen: 'camps',
    question: 'cine vine la tabara?',
    expected: 'coach.camp-participants',
  },
  {
    role: 'COACH',
    screen: 'competitions',
    question: 'Cum fac un concurs de cros pentru copii?',
    expected: 'coach.competition-new',
  },
  {
    role: 'COACH',
    screen: 'competition-results',
    question: 'unde trec castigatorii',
    expected: 'coach.competition-podium',
  },
  {
    role: 'COACH',
    screen: 'locations',
    question: 'am o sala noua de antrenament, unde o adaug',
    expected: 'coach.location-new',
  },
  {
    role: 'COACH',
    screen: 'attendance',
    question: 'Cum bifez copiii care au venit azi?',
    expected: 'coach.attendance-mark',
  },
  {
    role: 'COACH',
    screen: 'attendance',
    question: 'unde e foaia cu codul pentru parinti la intrare',
    expected: 'coach.entrance-code',
  },
  {
    role: 'COACH',
    screen: 'attendance',
    question: 'cum scanez codul copilului cu telefonul',
    expected: 'coach.attendance-qr',
  },
  {
    role: 'COACH',
    screen: 'attendance',
    question: 'Cum văd părinții unde suntem cu autocarul?',
    expected: 'coach.live-location',
  },
  {
    role: 'COACH',
    screen: 'payments',
    question: 'un parinte mi-a dat banii in mana',
    expected: 'coach.cash-confirm',
  },
  {
    role: 'COACH',
    screen: 'profile',
    question: 'am primit un cod de la club, ce fac cu el',
    expected: 'coach.join-club',
  },
  { role: 'COACH', screen: 'dashboard', question: 'nu merge', expected: 'clarify' },
  {
    role: 'COACH',
    screen: 'dashboard',
    question: 'cum export lista de copii in Excel',
    expected: 'none',
  },
  {
    role: 'COACH',
    screen: 'dashboard',
    question: 'poti sa-mi creezi tu cursul de luni?',
    expected: 'coach.course-new',
  },
  {
    role: 'CLUB',
    screen: 'locations',
    question: 'Unde pun piscina nouă?',
    expected: 'club.location-new',
  },
  {
    role: 'CLUB',
    screen: 'locations',
    question: 'bazinul s-a mutat, cum schimb adresa',
    expected: 'club.location-edit',
  },
  {
    role: 'CLUB',
    screen: 'dashboard',
    question: 'Cum creez un curs și îl dau unui antrenor?',
    expected: 'club.course-new',
  },
  {
    role: 'CLUB',
    screen: 'courses',
    question: 'vreau sa schimb pretul la grupa de avansati',
    expected: 'club.course-edit',
  },
  {
    role: 'CLUB',
    screen: 'dashboard',
    question: 'cum adaug o activitate de o zi',
    expected: 'club.activity-new',
  },
  {
    role: 'CLUB',
    screen: 'camps',
    question: 'Facem tabără de vară, de unde încep?',
    expected: 'club.camp-new',
  },
  {
    role: 'CLUB',
    screen: 'camps',
    question: 'lista participantilor la tabara',
    expected: 'club.camp-participants',
  },
  {
    role: 'CLUB',
    screen: 'competitions',
    question: 'cum pun categorii de varsta la cupa clubului',
    expected: 'club.competition-categories',
  },
  {
    role: 'CLUB',
    screen: 'competitions',
    question: 'Cum public podiumul?',
    expected: 'club.competition-podium',
  },
  {
    role: 'CLUB',
    screen: 'attendance',
    question: 'unde vad cati copii au fost la antrenament',
    expected: 'club.attendance-mark',
  },
  {
    role: 'CLUB',
    screen: 'courses',
    question: 'Unde văd copiii înscriși la curs?',
    expected: 'club.enrollments-where',
  },
  {
    role: 'CLUB',
    screen: 'payments',
    question: 'cum confirm o plata in numerar',
    expected: 'club.cash-confirm',
  },
  {
    role: 'CLUB',
    screen: 'dashboard',
    question: 'vreau ca parintii sa plateasca online cu cardul',
    expected: 'club.card-payments',
  },
  {
    role: 'CLUB',
    screen: 'announcements',
    question: 'Cum anunț părinții că mâine nu avem antrenament?',
    expected: 'club.announcement-new',
  },
  {
    role: 'CLUB',
    screen: 'coaches',
    question: 'cum ii fac cont unui antrenor nou',
    expected: 'club.coach-add',
  },
  {
    role: 'CLUB',
    screen: 'coaches',
    question: 'cod de invitatie pentru antrenori',
    expected: 'club.coach-add',
  },
  {
    role: 'CLUB',
    screen: 'profile',
    question: 'Cum schimb logo-ul clubului?',
    expected: 'club.profile',
  },
  { role: 'CLUB', screen: 'dashboard', question: 'poze', expected: 'clarify' },
  {
    role: 'CLUB',
    screen: 'dashboard',
    question: 'cum trimit SMS la toti parintii',
    expected: 'none',
  },
  {
    role: 'CLUB',
    screen: 'dashboard',
    question: 'unde scanez codul qr al copilului',
    expected: 'none',
  },
]
