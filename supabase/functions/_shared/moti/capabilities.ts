export interface MotiMissingCapability {
  id: string;
  label: string;
  words: readonly string[];
  actions: readonly string[];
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
  "anunt",
  "anunta",
  "anuntam",
  "informez",
  "informa",
];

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
  },
  {
    id: "chat-apps",
    label: "mesaje pe WhatsApp, Telegram sau Messenger",
    words: ["whatsapp", "telegram", "messenger"],
    actions: SEND_ACTIONS,
  },
  {
    id: "export",
    label: "export în Excel sau CSV",
    words: ["excel", "csv", "xls", "xlsx", "export", "exporta", "exportez"],
    actions: EXPORT_ACTIONS,
  },
];

const NEGATIONS = new Set(["fara"]);
const TURNS = new Set(["dar", "ci", "insa", "doar", "numai"]);

function plainWords(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/whats app/g, "whatsapp")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

function negated(words: string[], index: number): boolean {
  for (let at = index - 1; at >= 0; at -= 1) {
    if (NEGATIONS.has(words[at])) return true;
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
  return asked && words.some((word) => capability.actions.includes(word));
}

export function missingCapability(
  text: string,
): MotiMissingCapability | undefined {
  const words = plainWords(text);
  return MOTI_MISSING_CAPABILITIES.find((capability) =>
    requested(words, capability),
  );
}
