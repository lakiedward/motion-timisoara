const PATTERNS: readonly RegExp[] = [
  /\b[1-8]\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])\d{6}\b/,
  /(\+40|\b0040|\b0)\s?7\d{2}([\s.-]?\d{3}){2}\b/,
  /[^\s@]+@[^\s@]+\.[a-z]{2,}/i,
  /\bRO\s?\d{2}\s?[A-Z]{4}(\s?[A-Z0-9]{4}){4}\b/i,
  /\b\d{4}([\s-]?\d{4}){2,3}\b/,
  /\b(copilul|copila|fiul|fiica|băiatul|baiatul|fata|elevul|eleva)\s+(meu|mea|lui|ei|nostru|noastră|noastra)?\s*[A-ZĂÂÎȘȚŞŢ][a-zăâîșțşţ]{2,}/,
];

export const MOTI_QUESTION_MAX = 300;

export function looksSensitive(text: string): boolean {
  return PATTERNS.some((pattern) => pattern.test(text));
}
