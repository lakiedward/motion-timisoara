export interface MotiMissingCapability {
  id: string;
  label: string;
  words: readonly string[];
}

export const MOTI_MISSING_CAPABILITIES: readonly MotiMissingCapability[] = [
  { id: "sms", label: "trimitere prin SMS", words: ["sms", "smsuri"] },
  {
    id: "chat-apps",
    label: "mesaje pe WhatsApp, Telegram sau Messenger",
    words: ["whatsapp", "whats app", "telegram", "messenger"],
  },
  {
    id: "export",
    label: "export în Excel sau CSV",
    words: ["excel", "csv", "xls", "xlsx", "export", "exporta", "exportez"],
  },
];

function plain(text: string): string {
  return ` ${text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()} `;
}

export function missingCapability(
  text: string,
): MotiMissingCapability | undefined {
  const words = plain(text);
  return MOTI_MISSING_CAPABILITIES.find((capability) =>
    capability.words.some((word) => words.includes(` ${word} `)),
  );
}
