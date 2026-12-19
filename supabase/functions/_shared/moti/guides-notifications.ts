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
];
