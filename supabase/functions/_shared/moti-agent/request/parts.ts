import { offer, people, venue } from "./fields.ts";
import { sport } from "./neutral.ts";
import { isTown } from "./places.ts";
import { fold } from "./text.ts";

const mark = "\\[t\\d+\\]";
const common = new RegExp(
  `^(?:(?:${sport}|${people}|mic[a]?|mici|mare|mari|noua|buna|salut|multumesc|rog|balta|de|pentru|si|cu)\\b\\s*)+$`,
);
const starts = new RegExp(`^${venue}\\b`);
const person = /\b(?:cu|pentru|lui|pe)\s+$/;
export const uncertain =
  /\b(?:fara|nici|sau|ori|deloc|niciodata|decat)\b|\bn[-’']/;
export const isCommon = (value: string) => common.test(fold(value));
export const isTitle = (value: string) =>
  /\p{Lu}/u.test(value) && !isCommon(value) && !isTown(value) &&
  !starts.test(fold(value)) &&
  !/^(?:luni|marti|miercuri|joi|vineri|sambata|duminica)\b/.test(fold(value));

export function modelName(text: string, value: string) {
  const at = text.indexOf(value);
  if (at < 0 || !/\[T\d+\]/.test(value) || /\[N\d+\]/.test(value)) return;
  const lead = new RegExp(
    `^(?:.*\\b)?${offer}\\s+(?:nou[a]?\\s*:?\\s*)?(?=${mark})`,
  ).exec(fold(value));
  const name = lead ? value.slice(lead[0].length) : value;
  const from = text.indexOf(name);
  return person.test(fold(text.slice(0, from))) ||
      /^\s+(?:din|de|pentru|cu|in|si)\s/.test(
        fold(text.slice(from + name.length)),
      ) ||
      /^[^\[]*[,;]/.test(name)
    ? undefined
    : name;
}

export function modelPlace(text: string, value: string) {
  if (!/\[T\d+\]/.test(value) || /\[N\d+\]/.test(value)) return;
  const bare = value.replace(/^(?:la|în|in|pe)\s+/i, "");
  const at = text.indexOf(bare);
  if (at < 0) return;
  const before = fold(text.slice(0, at));
  const lead = new RegExp(`\\b${venue}\\s+$`).exec(before);
  const start = lead ? lead.index : at;
  if (/\b(?:cu|pentru|lui|de\s+la)\s+$/.test(before.slice(0, start))) return;
  return text.slice(start, at + bare.length);
}
