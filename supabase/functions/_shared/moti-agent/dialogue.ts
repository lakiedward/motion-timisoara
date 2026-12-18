import {
  amountsIn,
  type Draft,
  pendingFields,
  propose,
  type Role,
  safeDraft,
} from "./proposal.ts";

// Offline pilot. Unresolved names and partial times stay on the draft only.
// A turn never selects a database record, grants permission or confirms a write.
const days = [
  /luni(?:le|a)?|lunii/,
  /marti(?:le|a)?|martii|mati/,
  /miercuri(?:le)?|miercurea|merc[u]?ri/,
  /joi(?:a)?/,
  /vineri(?:le|a)?/,
  /sambata/,
  /duminica/,
];
const hours = [
  "zero",
  "unu",
  "doua",
  "trei",
  "patru",
  "cinci",
  "sase",
  "sapte",
  "opt",
  "noua",
  "zece",
  "unsprezece",
  "douasprezece",
];
function clockText(t: string) {
  return t.replace(/(?<!\d )\bla pranz\b/g, "la 12 pranz")
    .replace(/\b(la|ora|pana)\s+([a-z]+)\b/g, (match, prefix, word) => {
      const hour = hours.indexOf(word);
      return hour < 0 ? match : prefix + " " + hour;
    }).replace(/\b(la|ora)\s+(\d{1,2})\s+si jumatate\b/g, "$1 $2:30");
}
function clock(h: string, m: string | undefined, part: string | undefined) {
  let n = Number(h);
  if (
    part === "dimineata" && n >= 12 || part === "pranz" && n !== 12 || n > 23 ||
    Number(m ?? 0) > 59
  ) return;
  if (part === "seara" || part === "dupa amiaza") {
    if (n === 0 || n === 12) return;
    if (n < 12) n += 12;
  }
  return String(n).padStart(2, "0") + ":" + (m ?? "00");
}
const ask = (reply: string) => ({ reply, needsInput: true as const });
export function dialogue(
  message: string,
  role: Role,
  locationId: string | null,
  prior?: Draft,
) {
  const raw = message.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .trim();
  let t = message.replace(/\d{4}-\d\d-\d\d/g, " data ").normalize("NFD")
    .replace(
      /\p{M}/gu,
      "",
    ).toLowerCase().replace(/[-–]/g, " ").replace(/\binnot\b/g, "inot").replace(
      /\s+/g,
      " ",
    );
  if (
    /\bnu (?:mai )?vreau (?:sa )?(?:o |il |l )?(?:mai )?(?:salv\w*|public\w*)\b/
      .test(t)
  ) return { reply: "Am oprit propunerea.", cancelled: true as const };
  if (/\b(?:scoate|ascunde|elimina)\b/.test(t)) {
    return ask("La ce ofertă te referi? Vrei să o ascunzi sau să o ștergi?");
  }
  if (
    /\b(?:ce am|ce cursuri am|citeste|arata|vezi|verific[a]? programul|cum arata|care e programul)\b/
      .test(t)
  ) return ask("Nu pot citi programul existent în această versiune.");
  if (
    /\b(?:m am razgandit|las[ao] (?:o )?balta|nu (?:o |il |l )?(?:mai )?(?:salva|publica)|renunt|anuleaza|abandoneaza|opreste te)\b/
      .test(t) && !/\bnu (?:anuleaza|renunt|abandoneaza)/.test(t)
  ) {
    return { reply: "Am oprit propunerea.", cancelled: true as const };
  }
  if (/\bsterg\w*/.test(t)) {
    return ask("La care ofertă te referi? Alege-o din listă.");
  }
  const choices = [
    ...new Set(
      t.match(/\b(?:curs\w*|tabar\w*|activitat\w*)/g)?.map((w) =>
        w.startsWith("curs")
          ? "save_course"
          : w.startsWith("tabar")
          ? "save_camp"
          : "save_activity"
      ),
    ),
  ];
  const single =
    /\b(?:o singura (?:zi|data|sedinta)|de o zi|sedinta unica|doar o data)\b/
      .test(t);
  const recurring = /\b(?:saptaman\w*|recurent\w*|fiecare|in fiecare)\b/.test(
    t,
  );
  const tool = prior?.tool ?? choices[0] ??
    (single ? "save_activity" : recurring ? "save_course" : undefined);
  if (
    (tool === "save_activity" && recurring) ||
    (tool === "save_course" && single)
  ) return ask("O singură activitate sau un curs recurent?");
  if (
    !tool || choices.length > 1 || choices.some((c) => c !== tool) ||
    /\b(sau|ori|nu|fara)\b/.test(t)
  ) return ask("Ce ofertă și ce variantă alegi?");
  if (
    !prior &&
    /\b(modific|schimb|mut|actualiz|edit|redenum|inlocui|corect)\w*/.test(t)
  ) return ask("Ce ofertă vrei să modifici?");
  const intent = prior?.args.intent === "update" ? "update" : "create";
  const args: Draft["args"] = { ...prior?.args, intent };
  const pending = pendingFields.parse(args.pending ?? {});
  delete args.pending;
  // Keep the original separators: folding a dash into whitespace makes
  // the upper bound look like a standalone quantity.
  const range = raw.match(
    /\b\d+(?:[.,]\d+)?\s*(?:%|lei|ron|locuri)?\s*(?:[-–—−]|pana la)\s*\d+(?:[.,]\d+)?\s*(?:de\s+)?(locuri\b|%|lei\b|ron\b|euro\b|eur\b)/u,
  );
  const approximate = /\b(pe la|cam la|aproximativ|in jurul|spre ora)\b/.test(
    t,
  );
  const questions = {
    capacity: "Câte locuri alegi exact?",
    time: "La ce oră exactă începe?",
    percent: "Ce procent exact alegi pentru avans?",
    price: "Ce preț exact alegi în lei?",
    choice: "Ce valoare exactă alegi?",
  };
  type Field = keyof typeof questions;
  const hold = (field: Field) => ({
    ...ask(questions[field]),
    draft: {
      tool,
      args: { ...args, pending: { ...pending, clarification: field } },
    },
  });
  const waiting = pending.clarification;
  if (waiting) {
    const answer = raw.replace(/[.!]$/, "");
    const explicit = {
      capacity: /^(?:aleg |exact )?\d+ (?:de )?locuri$/,
      percent: /^(?:avans(?: de)? )?\d+\s*%(?: avans)?$/,
      price: /^(?:pret(?:ul)? |aleg )?\d+(?:,\d{1,2})? (?:de )?(?:lei|ron)$/,
      time:
        /^(?:(?:exact )?(?:la|ora) )?(?:\d{1,2}(?::\d\d)?|unu|doua|trei|patru|cinci|sase|sapte|opt|noua|zece|unsprezece|douasprezece|pranz)(?: dimineata| seara| la pranz)?$/,
      choice: /^$/,
    };
    if (!explicit[waiting].test(answer)) return hold(waiting);
    if (waiting === "time" && /^\d/.test(answer)) t = "la " + answer;
    if (waiting === "percent" && !answer.includes("avans")) {
      t = "avans " + answer;
    }
    delete pending.clarification;
  }
  if (range) {
    return hold(
      range[1] === "locuri"
        ? "capacity"
        : range[1] === "%"
        ? "percent"
        : "price",
    );
  }
  if (
    approximate &&
    (args.schedule || args.startTime || args.endTime || pending.start ||
      tool === "save_camp")
  ) return hold("time");
  if (approximate) pending.clarification = "time";
  const patch: Draft["args"] = {};
  const amounts = amountsIn(t);
  if (
    /\b(?:reduc\w*|discount\w*|frati\w*|comision\w*|tva|major\w*)\b/.test(t)
  ) return ask("La ce tarif se referă schimbarea?");
  const withoutMoney = amounts.length ? t.replace(amounts[0][0], " suma ") : t;
  const clockWords = clockText(withoutMoney).replace(
    /\b(la|ora)\s+(\d{1,2})\s+si un sfert\b/g,
    "$1 $2:15",
  );
  const percentages = [
    ...clockWords.matchAll(
      /\b(\d+)\s*%|o cincime|un sfert|jumatate/g,
    ),
  ];
  if (
    amounts.length > 1 || percentages.length > 1 ||
    /[\d][.,]\d+%|[.,]\d+\s*(?:de )?(?:lei|ron|eur)\b/.test(
      t.replace(/\d{1,3}(?:\.\d{3})+(?=\s)/g, "").replace(
        /\d+,\d{1,2}(?=\s)/g,
        "",
      ),
    ) || /(?:^|\s)[-−]\s*\d/.test(message)
  ) return ask("Ce sumă sau procent folosim?");
  let changed = false;
  if (amounts.length) {
    const [, whole, decimal, unit] = amounts[0];
    const price = Number(whole.replace(/[.\s]/g, "")) * 100 +
      Number((decimal ?? "").padEnd(2, "0"));
    patch.currency = unit.startsWith("eu") ? "EUR" : "RON";
    if (args.currency && args.currency !== patch.currency) {
      return ask("Confirmă moneda și tarifele dorite.");
    }
    if (tool === "save_activity" && intent === "update") {
      if (patch.currency !== "RON") return ask("Care este prețul în lei?");
      delete patch.currency;
    }
    if (tool === "save_camp") {
      const fixed =
        /\bavans(?:ul)?\s+(?:(?:fix|de|la|este|e)\s+)*suma\b|\bsuma\s+(?:in )?avans\b/
          .test(withoutMoney);
      if (fixed) {
        if (
          percentages.length || price === 0 ||
          !(pending.tariff || args.agePrices || args.adultPrice) ||
          pending.tariff !== undefined && price >= pending.tariff
        ) return ask("Ce avans fix mai mic decât tariful alegi?");
        patch.depositMode = "FIXED";
        patch.depositValue = price;
      } else {
        if (
          args.agePrices || args.adultPrice ||
          (!percentages.length && /\bavans\w*\b/.test(t))
        ) return ask("Ce tarif sau avans fix dorești să modifici?");
        pending.tariff = price;
      }
    } else patch[tool === "save_course" ? "pricePerSession" : "price"] = price;
    changed = true;
  }
  let evidence = message;
  if (percentages.length) {
    if (
      tool !== "save_camp" ||
      (!/\b(avans\w*|inainte)\b/.test(t) && !args.depositMode)
    ) return ask("La ce se referă procentul?");
    const [word, n] = percentages[0];
    const percent = n
      ? Number(n)
      : word === "o cincime"
      ? 20
      : word === "un sfert"
      ? 25
      : 50;
    patch.depositMode = "PERCENT";
    patch.depositValue = percent;
    if (!n) evidence += " " + percent + "%";
    changed = true;
  }
  const day = days.flatMap((re, i) =>
    new RegExp("\\b(?:" + re.source + ")\\b").test(t) ? [i + 1] : []
  );
  const times = [
    ...clockWords
      .matchAll(
        /\b(la|ora|pana la|pana|termina la)\s+(\d{1,2})(?::(\d{2}))?(?:\s+(?:la )?(dimineata|pranz|seara|dupa amiaza))?\b(?![.:]\d|\s*(?:%|(?:de\s+)?(?:lei|ron|euro|eur|locuri)))/g,
      ),
  ];
  if (
    day.length > 1 || times.length > 2 ||
    times.length === 2 && !times[1][1].includes("pana")
  ) return ask("Pentru ce zi și oră?");
  if (tool === "save_course" && (day.length || times.length)) {
    const schedule = args.schedule as {
      weekday: number;
      start: string;
      end: string;
    }[] | undefined;
    if (schedule && schedule.length > 1) {
      return ask("Ce ședință vrei să schimbi?");
    }
    Object.assign(pending, schedule?.[0]);
    if (day.length) pending.weekday = day[0];
    changed = true;
  } else if (day.length) return ask("Care este data exactă?");
  let clarify = "";
  if (approximate && !times.length) return hold("time");
  for (const [, prefix, h, m, part] of times) {
    const end = prefix.startsWith("pana") || prefix.startsWith("termina");
    const value = clock(h, m, part);
    if (!value) return ask("Ce oră exactă alegi?");
    if (approximate) {
      changed = true;
      clarify = "Te referi la " + value + " sau la altă oră exactă?";
      continue;
    }
    if (tool === "save_course") pending[end ? "end" : "start"] = value;
    else if (tool === "save_activity") {
      patch[end ? "endTime" : "startTime"] = value;
    } else return ask("La ce se referă ora?");
    changed = true;
  }
  if (tool === "save_activity") {
    if ((message.match(/\b\d{4}-\d\d-\d\d\b/g)?.length ?? 0) > 1) {
      return ask("Care este data activității?");
    }
    const date = message.match(/\b\d{4}-\d\d-\d\d\b/);
    if (date) {
      patch.activityDate = date[0];
      changed = true;
    }
  }
  {
    const seats = t.match(/\b(\d+)\s+(?:de )?locuri\b/);
    if (seats) {
      patch.capacity = Number(seats[1]);
      changed = true;
    }
  }
  if (tool === "save_activity") {
    const name = message.match(
      /(?:numele|denumirea|numește-o|numeste-o|redenumește-o|redenumeste-o)\s+(?:(?:este|în|in|să fie|sa fie)\s+)?([^,.!?]+)[.!?]?$/iu,
    )?.[1];
    if (name) {
      patch.name = name;
      changed = true;
    }
  }
  const { weekday, start, end } = pending;
  if (weekday && start && end) {
    if (start >= end) return ask("La ce oră se termină ședința?");
    patch.schedule = [{ weekday, start, end }];
    delete pending.weekday;
    delete pending.start;
    delete pending.end;
  }
  const place = message.match(
    /\b(?:sala|bazinul?|terenul|parcul)\s+[\p{L}\d]+/iu,
  )?.[0];
  if (place) {
    if (tool === "save_camp") patch.locationText = place;
    else {
      pending.location = place;
      delete args.locationId;
    }
    changed = true;
  } else if (args.locationId) delete pending.location;
  const sport = t.match(
    /\b(inot|tenis|fotbal|dans|gimnastica|karate|baschet)\b/,
  )?.[0];
  if (sport && tool !== "save_camp" && intent === "create") {
    if (!args.sportId) pending.sport = sport;
    if (!args.name) {
      patch.name = sport === "inot"
        ? "Înot"
        : sport[0].toUpperCase() + sport.slice(1);
    }
    changed = true;
  }
  if (args.sportId) delete pending.sport;
  const usePreference = !pending.location &&
    /\b(obisnuit\w*|preferat\w*)\b/.test(t);
  if (
    intent === "update" && tool === "save_activity" && usePreference &&
    locationId
  ) {
    args.locationId = locationId;
    changed = true;
  }
  if (intent === "update" && tool === "save_activity" && pending.location) {
    return ask("Selectează locația din listă.");
  }
  if (!changed && !usePreference) {
    return ask("Ce ai vrea să pregătesc sau să schimb?");
  }
  try {
    const result = propose(
      { tool, intent, args: JSON.stringify(patch), usePreference },
      role,
      locationId,
      { tool, args },
      evidence,
      [
        ...(pending.location ? ["locationId"] : []),
        ...(pending.sport ? ["sportId"] : []),
        ...(weekday || start || end ? ["schedule"] : []),
      ],
    );
    const next = result.draft.args;
    if (Object.keys(pending).length) next.pending = pending;
    safeDraft(result.draft);
    const details = clarify ? [clarify] : [];
    if (pending.location) details.push("Alege din listă locația indicată.");
    if (pending.sport) details.push("Selectează sportul indicat.");
    if (tool === "save_course" && !next.schedule && (weekday || start || end)) {
      details.push(
        "Mai am nevoie de " +
          [
            !weekday && "zi",
            !start && !clarify && "ora de început",
            !end && "ora de final",
          ]
            .filter(Boolean).join(", ") +
          ".",
      );
    }
    if (pending.tariff !== undefined && next.depositMode === "FIXED") {
      const fixed = Number(next.depositValue);
      if (fixed >= pending.tariff) {
        return ask("Ce avans fix mai mic decât tariful alegi?");
      }
      details.push(
        "Avans " + fixed / 100 + ", rest " + (pending.tariff - fixed) / 100 +
          " " + next.currency + ".",
      );
    }
    if (pending.tariff !== undefined && next.depositMode === "PERCENT") {
      const total = pending.tariff;
      const part = Math.round(total * Number(next.depositValue) / 100);
      if (part <= 0 || part >= total) {
        return ask("Ce avans mai mic decât tariful alegi?");
      }
      if (!amounts.length) {
        details.push(
          "Exemplu fără alocare pe vârste, avans " + part / 100 + ", rest " +
            (total - part) / 100 + " " + next.currency + ".",
        );
      }
    }
    const needsInput = !!clarify || !!next.pending ||
      result.reply.endsWith("?");
    return {
      ...result,
      reply: [...details, result.reply].join(" "),
      ...(needsInput ? { needsInput: true as const } : {}),
    };
  } catch {
    return ask("Verifică data, ora, prețul sau avansul. Ce valoare alegi?");
  }
}
