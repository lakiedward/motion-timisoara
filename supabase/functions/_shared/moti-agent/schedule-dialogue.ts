// Read-only entry point before planning. Session and previous day come from the
// server. Neither free-form history nor the model supplies an account or event.
export type ScheduleSession = {
  userId: string;
  role: string;
  clubId?: string | null;
};
export type ScheduleDay = ScheduleSession & {
  date: string;
  items: readonly { name: string; start: string; end: string }[];
};
export type ScheduleContext = ScheduleSession & { date: string; at: number };
export type ScheduleAnswer = { readOnly: true; reply: string; date?: string };
const days = [
  "duminica",
  "luni",
  "marti",
  "miercuri",
  "joi",
  "vineri",
  "sambata",
];
const iso = /^\d{4}-\d\d-\d\d$/;
function validDate(date: string) {
  return iso.test(date) && Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date;
}
function dateFor(text: string, now: Date): string | undefined {
  const dates = text.match(
    /\b(?:azi|astazi|maine|poimaine|luni|marti|miercuri|joi|vineri|sambata|duminica|\d{4}-\d\d-\d\d)\b/g,
  ) ?? [];
  if (
    dates.length !== 1 ||
    /\b(?:trecut\w*|viitoar\w*|peste|urmatoar\w*)\b/.test(text)
  ) return;
  const [day] = dates;
  if (iso.test(day)) return validDate(day) ? day : undefined;
  // Use UTC arithmetic on a local calendar label, never add 24 hours to an instant.
  const date = new Date(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Bucharest",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now),
  );
  const weekday = days.indexOf(day);
  const offset = weekday >= 0
    ? (weekday + 7 - date.getUTCDay()) % 7
    : day === "maine"
    ? 1
    : day === "poimaine"
    ? 2
    : 0;
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
function minutes(s: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) return NaN;
  return Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
}
function clock(n: number) {
  return String(Math.floor(n / 60)).padStart(2, "0") + ":" +
    String(n % 60).padStart(2, "0");
}
const answer = (reply: string, date?: string): ScheduleAnswer => ({
  readOnly: true,
  reply: date ? "Taberele nu sunt incluse.\n" + reply : reply,
  ...(date ? { date } : {}),
});
const unavailable = () =>
  answer("Nu pot verifica programul acestui cont acum.");
export async function scheduleDialogue<S extends ScheduleSession>(
  message: string,
  session: S,
  readSchedule: (s: S, date: string) => Promise<ScheduleDay>,
  now = new Date(),
  previous?: ScheduleContext,
): Promise<ScheduleAnswer | undefined> {
  const text = message.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/[-–](?!\d)/g, " ").replace(/\s+/g, " ").trim();
  const hypothetical =
    /\b(?:daca|ipotetic|cum ar fi|ar incepe|ar fi la|presupun\w*)\b/.test(text);
  const query =
    /\b(?:ce am|ce (?:cursuri|activitati|sedinte) am|ce e in program|arata\w*|afiseaza|citeste|cum arata|care e programul|verifica programul|programul meu|fara sa schimbi)\b/
      .test(text);
  if (!hypothetical && !query) return;
  if (
    !session.userId || !["COACH", "CLUB"].includes(session.role) ||
    !Number.isFinite(now.getTime())
  ) return unavailable();
  if (hypothetical && !/\b(?:incep\w*|mut\w*|ora|la \d|inceput)\b/.test(text)) {
    return answer("Ce oră de început vrei să analizăm?");
  }
  const prior = previous && previous.userId === session.userId &&
    previous.role === session.role && previous.clubId === session.clubId &&
    validDate(previous.date) && now.getTime() >= previous.at &&
    now.getTime() - previous.at < 900000;
  const hasDate =
    /\b(?:azi|astazi|maine|poimaine|luni|marti|miercuri|joi|vineri|sambata|duminica|peste|trecut\w*|viitoar\w*|saptaman\w*|\d{4}-\d\d-\d\d)\b/
      .test(text);
  const date = hypothetical && prior && !hasDate
    ? previous.date
    : dateFor(text, now);
  if (!date) return answer("Pentru ce zi vrei să verific programul?");
  try {
    const day = await readSchedule(session, date);
    if (
      day.userId !== session.userId || day.role !== session.role ||
      day.date !== date || !Array.isArray(day.items)
    ) return unavailable();
    const items = day.items.map(({ name, start, end }) => {
      if (
        typeof name !== "string" || !name.trim() || name.length > 150 ||
        /[\r\n]/.test(name) || !(minutes(start) < minutes(end))
      ) throw Error("bad_entry");
      return { name: name.trim(), start, end };
    }).sort((a, b) => a.start.localeCompare(b.start));
    const label = date.split("-").reverse().join(".");
    if (!items.length) {
      return answer("Pe " + label + " nu ai ședințe programate.", date);
    }
    const list = items.map((x) => x.start + "–" + x.end + " " + x.name).join(
      "\n",
    );
    if (!hypothetical) {
      return answer("Programul din " + label + "\n" + list, date);
    }
    if (items.length !== 1) {
      return answer("La care dintre ședințe te referi?\n" + list, date);
    }
    const matches = [
      ...text.matchAll(/\b(?:la|ora)\s+(?:ora )?(\d{1,2})(?::(\d\d))?\b/g),
    ];
    if (
      matches.length !== 1 ||
      /\d[.,]\d|\blei\b|\d+:\d{1,2}:|\bsi (?:un|jumatate)/.test(text) ||
      /\b(?:sau|ori|cam|pe la|aproximativ|seara|dimineata|pranz|pana)\b/.test(
        text,
      )
    ) return answer("La ce oră exactă ar începe?", date);
    const [, h, m] = matches[0];
    const start = minutes(h.padStart(2, "0") + ":" + (m ?? "00"));
    const item = items[0];
    const end = start + minutes(item.end) - minutes(item.start);
    if (!Number.isFinite(start) || end >= 1440) {
      return answer("Ce interval din aceeași zi vrei să analizăm?", date);
    }
    return answer(
      "Pe " + label + ", " + item.name + " ar fi între " + clock(start) +
        " și " + clock(end) +
        ", cu aceeași durată. Programul rămâne neschimbat.",
      date,
    );
  } catch {
    return unavailable();
  }
}
