import { deepStrictEqual as eq } from "node:assert/strict";
import { createOfflineLunaPlan } from "./luna-offline.ts";
import type { Draft } from "./interpreter.ts";

for (const role of ["COACH", "CLUB"]) {
  const tool = "save_camp";
  const saved = crypto.randomUUID(), other = crypto.randomUUID();
  const original: Draft = {
    tool,
    args: {
      intent: "update",
      id: crypto.randomUUID(),
      price: 150000,
      capacity: 8,
      title: "Privat",
      locationId: saved,
    },
  };
  const patch = (changes: object, evidence: object) => ({
    kind: "patch",
    tool,
    changes,
    evidence,
  });
  const name = patch({ name: "Nordica" }, { name: "Nordica" });
  const message = "Creează tabăra Nordica la locația obișnuită";

  Deno.test(role + " saved place is added only by the server", async () => {
    const seen: string[] = [];
    const plan = createOfflineLunaPlan((turn) => {
      seen.push(JSON.stringify(turn));
      return Promise.resolve({
        ...name,
        useSavedLocation: turn.hasSavedLocation,
      });
    });
    for (const locationId of [saved, other, null, saved]) {
      const result = await plan({ message, locationId }, null, { role });
      eq(result.draft?.args, {
        intent: "create",
        title: "Nordica",
        ...(locationId ? { locationId } : {}),
      });
    }
    const edited = await plan(
      { message, draft: original, locationId: other },
      null,
      { role },
    );
    eq(edited.draft?.args, { ...original.args, title: "Nordica" });
    for (const value of [saved, other, original.args.id, "Privat", "150000"]) {
      eq(seen.join("").includes(String(value)), false);
    }
  });

  Deno.test(role + " a number from the model goes to the form", async () => {
    let calls = 0;
    const run = (text: string, answer: unknown) =>
      createOfflineLunaPlan(() => {
        calls++;
        return Promise.resolve(answer);
      })({ message: text, locationId: saved, draft: original }, null, { role });
    for (
      const changes of [
        { capacity: 12 },
        { name: "Nordica", price: 1 },
        { time: "19:00" },
        { percent: 20 },
      ]
    ) {
      const after = await run(message, patch(changes, {}));
      eq([after.form, after.draft], [true, original]);
    }
    eq(calls, 4);
  });

  Deno.test(role + " identity and missing evidence are refused", async () => {
    for (
      const bad of [
        { kind: "execute", tool },
        patch({ id: other }, { id: "Nordica" }),
        patch({ locationId: other }, { locationId: "Nordica" }),
        patch({ name: "Nordica" }, {}),
        patch({ name: "Nordica" }, { name: "Sudica" }),
        { ...name, useSavedLocation: true },
        { ...name, selection: { field: "name", value: "Nordica" } },
      ]
    ) {
      const result = await createOfflineLunaPlan(() => Promise.resolve(bad))(
        { message, locationId: saved, draft: original },
        null,
        { role },
      );
      eq(result.needsInput, true);
      eq(result.draft, original);
    }
  });
}
