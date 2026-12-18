// deno-lint-ignore-file no-import-prefix -- pinned project helpers
import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.177.0/testing/asserts.ts";
import { scheduleDialogue, type ScheduleSession } from "./schedule-dialogue.ts";
const now = new Date("2026-12-17T22:04Z");
const date = "2026-12-18";
const question = "Arată-mi ce am vineri, fără să schimbi nimic";
const whatIf = "Dar dacă ar începe la 19?";
for (const role of ["COACH", "CLUB"]) {
  const session = {
    userId: "active",
    role,
    clubId: role === "CLUB" ? "club" : null,
  };
  const context = { ...session, date, at: now.getTime() };
  const item = {
    start: "16:30",
    end: "17:45",
    name: "Tenis",
    participants: ["private"],
  };
  const reader = (s: ScheduleSession, date: string) =>
    Promise.resolve({ ...s, date, items: [item] });
  Deno.test(
    role + " read, reread and hypothetical are local and read-only",
    async () => {
      const calls: string[] = [];
      const read = (s: ScheduleSession, d: string) => {
        assertEquals(s, session);
        calls.push(d);
        return reader(s, d);
      };
      const a = await scheduleDialogue(question, session, read, now);
      assertEquals(a?.date, date);
      assert(
        a?.reply.includes("16:30–17:45 Tenis") &&
          a.reply.includes("Taberele nu sunt incluse."),
      );
      const b = await scheduleDialogue(whatIf, session, read, now, context);
      assert(b?.reply.includes("19:00 și 20:15"));
      assertEquals(calls, [date, date]);
      for (const answer of [a, b]) {
        assert(answer?.readOnly && !JSON.stringify(answer).includes("private"));
        assertEquals(Object.keys(answer).sort(), ["date", "readOnly", "reply"]);
      }
    },
  );
  Deno.test(
    role + " Bucharest civil dates across summer, DST and year boundary",
    async () => {
      for (
        const [stamp, day, expected] of [
          ["2026-07-02T21:10Z", "azi", "2026-07-03"],
          ["2026-03-28T22:30Z", "mâine", "2026-03-30"],
          ["2026-10-24T21:30Z", "mâine", "2026-10-26"],
          ["2026-12-31T22:01Z", "vineri", "2027-01-01"],
          ["2026-12-19T12:00Z", "vineri", "2026-12-25"],
        ]
      ) {
        assertEquals(
          (await scheduleDialogue(
            "ce am " + day,
            session,
            reader,
            new Date(stamp),
          ))?.date,
          expected,
        );
      }
    },
  );
  Deno.test(
    role + " account, role, day, freshness and denial isolation",
    async () => {
      let count = 0;
      const deny = () => {
        count++;
        throw Error("private");
      };
      for (
        const previous of [
          undefined,
          { ...context, userId: "other" },
          { ...context, role: "OTHER" },
          { ...context, clubId: "other" },
          { ...context, at: 0 },
        ]
      ) {
        assert(
          (await scheduleDialogue(whatIf, session, deny, now, previous))
            ?.readOnly,
        );
      }
      for (
        const q of [
          "Ce am joi sau vineri?",
          "Arată-mi programul 2026-02-31",
          "Dacă îl mut la 19?",
        ]
      ) assert((await scheduleDialogue(q, session, deny, now))?.readOnly);
      await scheduleDialogue(
        question,
        { ...session, role: "ADMIN" },
        deny,
        now,
      );
      assertEquals(count, 0);
      for (
        const mismatch of [{ userId: "other" }, { role: "OTHER" }, {
          date: "2026-12-19",
        }]
      ) {
        const result = await scheduleDialogue(
          question,
          session,
          async (s, d) => ({ ...await reader(s, d), ...mismatch }),
          now,
        );
        assert(result?.readOnly && !result.reply.includes("Tenis"));
      }
      assert(
        !(await scheduleDialogue(question, session, deny, now))?.reply.includes(
          "private",
        ),
      );
      assertEquals(
        await scheduleDialogue("Fă un curs", session, deny, now),
        undefined,
      );
    },
  );
  Deno.test(role + " empty, ambiguous, invalid hour and midnight", async () => {
    for (
      const [items, expected] of [[[], "nu ai"], [
        [item, item],
        "La care",
      ]] as const
    ) {
      const result = await scheduleDialogue(
        whatIf,
        session,
        () => Promise.resolve({ ...session, date, items }),
        now,
        context,
      );
      assert(result?.readOnly && result.reply.includes(expected));
    }
    for (const h of ["19 sau 20", "25:00", "23:30"]) {
      const result = await scheduleDialogue(
        "Dacă începe la " + h + "?",
        session,
        reader,
        now,
        context,
      );
      assert(result?.readOnly && result.reply.endsWith("?"));
    }
  });
}
