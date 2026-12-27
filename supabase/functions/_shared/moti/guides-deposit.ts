import { bothPortals, type MotiGuide } from "./types.ts";

export function campDepositGuides(launched: boolean): MotiGuide[] {
  return bothPortals(() => ({
    key: "camp-deposit",
    webOnly: true,
    category: "Tabere",
    screens: launched ? ["camps", "camp-form"] : [],
    title: "Cum setez avansul la tabără?",
    answer: launched
      ? "La „Categorii și costuri” alegi „Sumă fixă” sau „Procent” pentru fiecare participant plătitor. Avansul și restul se achită doar cash."
      : "Avansul la tabere nu este disponibil încă. Deocamdată creezi tabăra fără avans.",
    phrases: [
      "avans la tabara",
      "procent de avans",
      "avans pentru adult",
      "copil gratuit avans",
    ],
    steps: launched
      ? [
        "În „Tabere” apasă „Tabără nouă”. Pentru o tabără existentă, apasă „Editează” pe rândul ei. Se deschide „Editează tabăra”.",
        "Mergi la „Categorii și costuri” → „Avans per participant plătitor”. Implicit este „Fără avans”.",
        "Alege „Sumă fixă” în moneda taberei sau „Procent” întreg între 1 și 99. Avansul trebuie să fie pozitiv și mai mic decât tariful fiecărui plătitor.",
        "Avansul se aplică doar tarifelor pozitive. Procentul se calculează separat pentru fiecare copil sau adult, la tariful propriu. Participanții gratuiți nu plătesc avans.",
        "Apasă „Continuă”, verifică datele și apasă „Salvează”. Pentru a renunța la avans alege „Fără avans”. Modificările se aplică doar înscrierilor noi.",
        "Pentru o sumă pozitivă în numerar, părintele apasă „Înscriere cu obligație de plată”. Dacă totul e gratuit, apasă „Finalizează”.",
        "La înscrierea cu avans apare „Locul este rezervat. Plătește avansul în numerar organizatorului.” Înscrierea devine activă după confirmarea plății integrale.",
        "Pentru a relua plata cu cardul, debifează participanții cu avans. Îi poți înscrie separat.",
        "„Modifică selecția” duce la prima bifă „Cu avans”, fără să o schimbe. Părintele debifează manual, apoi reia plata anterioară pentru copil sau adult.",
      ]
      : [
        "Formularul de tabără nu are acum un câmp pentru avans.",
        "La „Categorii și costuri” pui prețul întreg pe categorie de vârstă.",
        "Părintele plătește prețul întreg, fără avans și rest.",
      ],
    path: "/camps",
    label: "Deschide Tabere",
  }));
}

export function campInstallmentGuides(launched: boolean): MotiGuide[] {
  return bothPortals(() => ({
    key: "camp-installments",
    webOnly: true,
    category: "Plăți",
    screens: launched ? ["payments", "camps"] : [],
    title: "Cum confirm avansul și restul la tabără?",
    answer: launched
      ? "În „Încasări cash” → „De confirmat” apasă „Confirmă avansul”, apoi, când primești diferența, „Confirmă restul”. Confirmă doar banii primiți."
      : "Avansul la tabere nu este disponibil încă, deci nu ai avans sau rest de confirmat. Pentru plata integrală cash folosești „Confirmă încasarea”.",
    phrases: [
      "confirm avansul",
      "confirm restul de plata",
      "cat a ramas de achitat la tabara",
    ],
    steps: launched
      ? [
        "Verifică participantul și sumele „Total”, „Avans”, „Achitat” și „Rest după avans”. După confirmarea avansului, sumarul de încasat scade cu suma primită.",
        "După ce primești avansul cash, verifică suma și apasă „Confirmă avansul · [sumă]”, apoi „Da, am primit banii”.",
        "Locul se rezervă la înscriere. După avans apare „Avans confirmat. Locul rămâne rezervat. Confirmă restul după ce îl primești.”",
        "Când primești suma de la „Rest”, revino la „De confirmat”. Verifică suma și apasă „Confirmă restul · [sumă]”, apoi „Da, am primit banii”.",
        "Înscrierea devine activă după confirmarea plății integrale. Avansul singur nu activează înscrierea.",
      ]
      : [
        "Deschide „Încasări cash” din meniu, apoi „De confirmat”.",
        "Pentru plata integrală apasă „Confirmă încasarea”.",
        "Verifică suma și apasă „Da, am primit banii” doar după ce ai primit suma afișată.",
      ],
    path: "/payments",
    label: "Deschide Încasări cash",
  }));
}

export function cashConfirmGuides(launched: boolean): MotiGuide[] {
  return bothPortals(() => ({
    key: "cash-confirm",
    category: "Plăți",
    screens: ["dashboard", "payments"],
    title: "Cum confirm că am primit banii cash?",
    answer:
      "În „Încasări cash” → „De confirmat” apasă „Confirmă încasarea” pentru plata integrală." +
      (launched
        ? " La taberele cu avans confirmi separat avansul și restul."
        : ""),
    phrases: [
      "confirm plata cash",
      "am primit banii",
      "plata numerar",
      "sume primite la intalnire",
      "incasez in numerar",
      "incasari cash",
      "parintele a platit cash",
      "mi a dat banii in mana",
    ],
    steps: [
      "Deschide „Încasări cash” din meniu.",
      "La „Încasate” verifici plățile confirmate. Pentru o plată nouă, caut-o la „De confirmat”.",
      "Pentru plata integrală apasă „Confirmă încasarea”." +
      (launched
        ? " La taberele cu avans apasă „Confirmă avansul” sau „Confirmă restul”, după caz."
        : ""),
      "Verifică suma și apasă „Da, am primit banii” doar după ce ai primit suma afișată.",
    ],
    path: "/payments",
    label: "Deschide Încasări cash",
  }));
}
