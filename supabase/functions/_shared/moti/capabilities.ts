export interface MotiMissingCapability {
  id: string;
  label: string;
  words: readonly string[];
  actions: readonly string[];
  nouns: readonly string[];
}

const SEND_ACTIONS = [
  "trimit",
  "trimite",
  "trimiti",
  "trimitem",
  "trimiteti",
  "trimita",
  "scriu",
  "scrie",
  "scriem",
  "scrieti",
  "notific",
  "notifica",
  "notificam",
  "postez",
  "posta",
  "posteaza",
  "postam",
  "distribui",
  "distribuiesc",
  "partajez",
  "partaja",
  "anunta",
  "anuntam",
  "informez",
  "informa",
];

const SEND_NOUNS = ["anunt", "mesaj", "mesaje", "notificare", "notificari"];

const OBSERVE = new Set([
  "vad",
  "verific",
  "primesc",
  "primit",
  "primeste",
  "primesti",
  "gasesc",
  "apare",
  "citesc",
]);

const EXPORT_ACTIONS = [
  "export",
  "exporta",
  "exportez",
  "exportam",
  "descarc",
  "descarca",
  "descarcam",
  "salvez",
  "salva",
  "generez",
  "genera",
  "scot",
  "scoate",
  "obtin",
  "obtine",
  "vreau",
];

export const MOTI_MISSING_CAPABILITIES: readonly MotiMissingCapability[] = [
  {
    id: "sms",
    label: "trimitere prin SMS",
    words: ["sms", "smsuri"],
    actions: SEND_ACTIONS,
    nouns: SEND_NOUNS,
  },
  {
    id: "chat-apps",
    label: "mesaje pe WhatsApp, Telegram sau Messenger",
    words: ["whatsapp", "telegram", "messenger"],
    actions: SEND_ACTIONS,
    nouns: SEND_NOUNS,
  },
  {
    id: "export",
    label: "export în Excel sau CSV",
    words: ["excel", "csv", "xls", "xlsx", "export", "exporta", "exportez"],
    actions: EXPORT_ACTIONS,
    nouns: [],
  },
];

const SHARED_BY_USER = new Set([
  "link",
  "linkul",
  "linkuri",
  "linkurile",
  "invitatie",
  "invitatia",
  "invitatii",
  "invitatiei",
]);

const TURNS = new Set(["dar", "ci", "insa", "doar", "numai"]);
const MEANS = new Set(["prin", "pe", "in", "cu", "folosind"]);

function sentences(text: string): string[][] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/whats app/g, "whatsapp")
    .split(/[.?!;\n]+/)
    .map((part) =>
      part
        .replace(/[^a-z0-9]+/g, " ")
        .trim()
        .split(" ")
        .filter(Boolean),
    )
    .filter((words) => words.length > 0);
}

function negated(words: string[], index: number): boolean {
  for (let at = index - 1; at >= 0; at -= 1) {
    if (words[at] === "fara") return true;
    if (words[at] === "nu" && MEANS.has(words[at + 1])) return true;
    if (TURNS.has(words[at])) return false;
  }
  return false;
}

function requested(
  words: string[],
  capability: MotiMissingCapability,
): boolean {
  const asked = words.some(
    (word, index) => capability.words.includes(word) && !negated(words, index),
  );
  if (!asked) return false;
  if (capability.id !== "export" && words.some((word) => SHARED_BY_USER.has(word))) {
    return false;
  }
  if (words.some((word) => capability.actions.includes(word))) return true;
  return (
    !words.some((word) => OBSERVE.has(word)) &&
    words.some((word) => capability.nouns.includes(word))
  );
}

export function missingCapability(
  text: string,
): MotiMissingCapability | undefined {
  const parts = sentences(text);
  return MOTI_MISSING_CAPABILITIES.find((capability) =>
    parts.some((words) => requested(words, capability)),
  );
}
