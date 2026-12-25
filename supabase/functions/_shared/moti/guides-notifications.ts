import { bothPortals, type MotiGuide } from "./types.ts";

export const NOTIFICATION_GUIDES: readonly MotiGuide[] = [
  ...bothPortals(() => ({
    key: "notifications",
    category: "Notificări",
    screens: ["dashboard"],
    webOnly: true,
    title: "Unde văd notificările și cum le marchez ca citite?",
    answer: "Apasă clopoțelul „Notificări” din panou. Acolo vezi istoricul ultimelor 30 de zile, chiar dacă alertele din browser sunt oprite.",
    phrases: [
      "unde vad notificarile",
      "clopotelul de notificari",
      "istoric notificari",
      "marchez toate notificarile ca citite",
    ],
    steps: [
      "Pe calculator, clopoțelul e sus în meniul din stânga. Pe telefon, îl găsești în bara de sus a site-ului.",
      "Pentru o singură notificare necitită, apasă bifa „Marchează ca citită” de lângă ea.",
      "Dacă ai notificări necitite, apasă „Marchează toate ca citite” pentru întreaga listă.",
      "Pentru alte pagini din istoric, folosește „Mai vechi” și „Mai noi”.",
    ],
    path: "",
    label: "Deschide panoul",
  })),
  ...bothPortals(() => ({
    key: "browser-alerts",
    category: "Notificări",
    screens: ["dashboard"],
    webOnly: true,
    title: "Cum activez sau opresc alertele din browser?",
    answer: "Apasă clopoțelul „Notificări”, apoi „Setări de notificare”. Alertele sunt opționale. Dacă activarea nu e disponibilă, poți consulta istoricul.",
    phrases: [
      "activez alertele in browser",
      "dezactivez notificarile",
      "opresc alertele",
      "setari de notificare",
    ],
    steps: [
      "Dacă apare „Configurează alertele”, apasă butonul și citește explicația. Mesajul poate apărea și pe ecranul blocat.",
      "Dacă vrei alerte, apasă „Activează alertele” și acordă permisiunea dacă browserul o cere. Poți alege și „Nu acum”.",
      "Pentru a le opri pe toate dispozitivele contului, apasă „Dezactivează notificările” în Motion.",
      "Pentru a le opri doar aici, blochează notificările site-ului din setările browserului.",
    ],
    path: "",
    label: "Deschide panoul",
  })),
  ...bothPortals((portal) => ({
    key: "assistant-disconnect",
    category: "Profil",
    screens: ["profile"],
    webOnly: true,
    title: "Cum deconectez un asistent?",
    answer: "Deconectarea îi oprește imediat accesul la cont. Dacă vrei să oprești doar accesul la notificări, apasă „Acces permis” și alege „Oprește accesul la notificări”.",
    phrases: ["deconectez un asistent", "elimin un asistent conectat", "scot asistentul din cont"],
    steps: [
      portal === "coach"
        ? "Deschide „Profilul meu” și mergi la „Asistenți conectați”."
        : "Deschide „Profil club” și mergi la „Asistenți conectați”.",
      "Lângă asistentul dorit, apasă „Deconectează”. Pe ecrane mici apare doar pictograma cu lanțul rupt.",
      "Verifică numele din fereastra de confirmare și apasă „Deconectează”. Îl poți conecta din nou din aplicația lui.",
    ],
    path: "/profile",
    label: portal === "coach" ? "Profilul meu" : "Deschide Profil club",
  })),
  ...bothPortals((portal) => ({
    key: "assistant-inbox-access",
    category: "Notificări",
    screens: ["profile"],
    webOnly: true,
    title: "Cum dau sau retrag accesul unui asistent la notificări?",
    answer: "În profil, la „Asistenți conectați”, apasă starea de lângă asistentul dorit. Accesul e oprit implicit și se acordă separat pentru rolul activ.",
    phrases: [
      "dau asistentului acces la notificari",
      "opresc accesul asistentului la notificari",
      "retrag permisiunea asistentului",
      "asistenti conectati",
    ],
    steps: [
      portal === "coach"
        ? "Deschide „Profilul meu” și mergi la „Asistenți conectați”."
        : "Deschide „Profil club” și mergi la „Asistenți conectați”.",
      "Pentru a acorda acces, apasă „Acces oprit”. În „Acces la notificări”, verifică numele și ce date primește asistentul, apoi alege „Permite accesul la notificări”.",
      "Pentru a retrage accesul, apasă „Acces permis” lângă acel asistent, verifică numele și alege „Oprește accesul la notificări”. Asistentul rămâne conectat.",
      "Verifică noua stare lângă nume. Dacă apare „Reverifică”, apasă butonul pentru a afla starea actuală.",
    ],
    path: "/profile",
    label: portal === "coach" ? "Profilul meu" : "Deschide Profil club",
  })),
];
