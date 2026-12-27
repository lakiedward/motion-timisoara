import { deepStrictEqual as eq } from "node:assert/strict";
import { createInterpreter, type Draft } from "./interpreter.ts";

const course = "save_course";
const patch = (changes: Record<string, unknown>, tool = course) => ({
  kind: "patch",
  tool,
  changes,
});
for (const role of ["CLUB", "COACH"] as const) {
  const original: Draft = {
    tool: course,
    args: {
      id: crypto.randomUUID(),
      intent: "update",
      name: "Privat",
      capacity: 8,
      pricePerSession: 5000,
      schedule: [{ weekday: 1, start: "18:00", end: "19:00" }],
    },
  };
  const run = (message: string, answer: unknown, draft?: Draft) =>
    createInterpreter(role, () => Promise.resolve(answer))({ message, draft });

  Deno.test(role + " title, place, day and description are kept", async () => {
    const created = await run(
      "Curs Delfinii joi, locația: Sala Iris",
      patch({ name: "Delfinii", day: "joi", location: "Sala Iris" }),
    );
    eq(created.draft?.args, {
      intent: "create",
      name: "Delfinii",
      day: "joi",
      location: "Sala Iris",
    });
    const text = await run(
      "Pune descrierea: Ateliere vesele",
      patch({ description: "Ateliere vesele" }),
      created.draft,
    );
    eq(text.draft?.args, {
      ...created.draft?.args,
      description: "Ateliere vesele",
    });
    eq(
      (await run("Renunț", { kind: "cancel" }, text.draft)).cancelled,
      true,
    );
  });

  Deno.test(role + " a day changes only the weekday of a session", async () => {
    const moved = await run(
      "Mută cursul de luni pe joi",
      patch({ day: "joi" }),
      original,
    );
    eq(moved.draft?.args, {
      ...original.args,
      schedule: [{ weekday: 4, start: "18:00", end: "19:00" }],
    });
    for (const day of ["luni", "marți"]) {
      const bad = await run(
        "Mută cursul de luni pe joi",
        patch({ day }),
        original,
      );
      eq(bad.needsInput, true);
      eq(bad.draft, original);
    }
    const two = {
      ...original,
      args: {
        ...original.args,
        schedule: [original.args.schedule, original.args.schedule].flat(),
      },
    } as Draft;
    eq((await run("Mută pe joi", patch({ day: "joi" }), two)).draft, two);
  });

  Deno.test(role + " a number from the model applies nothing", async () => {
    for (
      const extra of [
        { time: "19:00" },
        { capacity: 12 },
        { price: 5000 },
        { percent: 30 },
        { schedule: [] },
      ]
    ) {
      for (const changes of [extra, { name: "Delfinii", ...extra }]) {
        const result = await run(
          "Redenumește cursul în Delfinii",
          patch(changes),
          original,
        );
        eq(result.form, true);
        eq(result.needsInput, true);
        eq(result.draft, original);
      }
    }
    const asked = await run(
      "Fă-l altfel",
      { kind: "clarify", tool: course, field: "price" },
      original,
    );
    eq(asked.form, true);
    eq(asked.draft, original);
  });

  Deno.test(role + " invented or foreign values change nothing", async () => {
    for (
      const answer of [
        patch({ name: "Inventat" }),
        patch({ name: "Delfinii", id: crypto.randomUUID() }),
        patch({ name: "Delfinii" }, "save_camp"),
        patch({ name: "Delfinii", day: "joi" }),
        patch({}),
        { kind: "execute", tool: course },
        { kind: "clarify", tool: course, field: "choice" },
        undefined,
      ]
    ) {
      const result = await run(
        "Redenumește cursul în Delfinii",
        answer,
        original,
      );
      eq(result.needsInput, true);
      eq(result.form, undefined);
      eq(result.draft, original);
    }
  });

  Deno.test(role + " the model never sees saved values", async () => {
    const turns: unknown[] = [];
    await createInterpreter(role, (turn) => {
      turns.push(turn);
      return Promise.resolve({ kind: "cancel" });
    })({ message: "Renunț", draft: original });
    eq(turns, [{ message: "Renunț", tool: course, fields: ["name"] }]);
  });
}

Deno.test("a camp title is announced to the model as a name", async () => {
  let fields: string[] = [];
  await createInterpreter("CLUB", (turn) => {
    fields = turn.fields;
    return Promise.resolve({ kind: "cancel" });
  })({
    message: "Renunț",
    draft: { tool: "save_camp", args: { intent: "create", title: "Delfinii" } },
  });
  eq(fields, ["name"]);
});
