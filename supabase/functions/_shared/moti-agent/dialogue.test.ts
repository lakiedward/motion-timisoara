// deno-lint-ignore-file no-import-prefix -- same cached assertion helpers as MCP
import {
  assert,
  assertEquals,
  assertRejects,
  assertThrows,
} from "https://deno.land/std@0.177.0/testing/asserts.ts";
import { createSessionPlan, offlineMetering } from "./luna.ts";
import { type Draft, propose, selectProposal } from "./proposal.ts";
import { allTools } from "../../mcp/tools/index.ts";
const id = "11111111-2222-4333-8444-555555555555";
const fail = () => {
  throw Error("unexpected transport or meter");
};
const plan = createSessionPlan({
  enabled: true,
  localDialogue: true,
  ...offlineMetering,
  send: fail,
});
for (const role of ["CLUB", "COACH"] as const) {
  Deno.test(
    role +
      " one-day activity, time corrections, explicit intent and cancellation",
    async () => {
      const single = await turn(
        "o singură ședință de tenis pe 2027-01-03 la 16 până la 18",
      );
      assertEquals(single.draft?.tool, "save_activity");
      const weekly = await turn("tenis în fiecare luni la 16 până la 18");
      assertEquals(weekly.draft?.tool, "save_course");
      assertEquals(
        (await turn("activitate săptămânală la 18")).draft,
        undefined,
      );
      const edit: Draft = {
        tool: "save_activity",
        args: { intent: "update", id },
      };
      const start = await turn("de fapt la 16:30", edit);
      const end = await turn("până la 17:45", start.draft);
      const capacity = await turn("20 de locuri", end.draft);
      const date = await turn("pe 2027-05-04", capacity.draft);
      const name = await turn("numele să fie Tenis", date.draft);
      assertEquals(name.draft?.args, {
        id,
        intent: "update",
        startTime: "16:30",
        endTime: "17:45",
        capacity: 20,
        activityDate: "2027-05-04",
        name: "Tenis",
      });
      assertEquals(
        (await turn("la 16 sau la 17", name.draft)).draft,
        undefined,
      );
      assertEquals((await turn("anulează", name.draft)).cancelled, true);
    },
  );
  Deno.test(role + " spoken hours, typos and unresolved requests", async () => {
    const a = await turn("Fă-mi un curs de înot luni la 6 seara.");
    const b = await turn("De fapt, pune-l marți.", a.draft);
    assertEquals(b.draft?.args.pending, {
      weekday: 2,
      start: "18:00",
      sport: "inot",
    });
    assert((await turn("m-am răzgândit", b.draft)).cancelled);
    const c = await turn(
      "Rezervăm 30 de locuri la tabăra de vară. Un sfert în avans, totalul de persoană e 1600 de lei.",
    );
    assertEquals(c.draft?.args.capacity, 30);
    assertEquals(c.draft?.args.depositValue, 25);
    const d = await turn(
      "la bazinu Nord as vrea innot pt copii, saptamanal joia pe la sase seara",
    );
    assert(d.needsInput && d.reply.includes("18:00"));
    assertEquals(d.draft?.args.pending, {
      weekday: 4,
      clarification: "time",
      location: "bazinu Nord",
      sport: "inot",
    });
    assertEquals(
      (await turn("la șase dimineață", d.draft)).draft?.args.pending,
      { weekday: 4, location: "bazinu Nord", sport: "inot", start: "06:00" },
    );
    assertEquals((await turn("la prânz", a.draft)).draft?.args.pending, {
      weekday: 1,
      sport: "inot",
      start: "12:00",
    });
    const remove = await turn("scoate-o pe aia de miercuri", a.draft);
    assert(
      !remove.draft && remove.reply.includes("ascunzi") &&
        remove.reply.includes("ștergi"),
    );
    assert((await turn("ce am miercuri?")).reply.includes("Nu pot citi"));
    const local = await plan(
      {
        message: "la locația obișnuită",
        locationId: id,
        context: [],
        draft: { tool: "save_activity", args: { intent: "update", id } },
      },
      { reserve: fail, settle: fail },
      { role },
    );
    assertEquals(local.draft?.args, { intent: "update", id, locationId: id });
  });
  Deno.test(
    role +
      " separate currency, fixed deposit, discount, cancellation and quarter-hour",
    async () => {
      const course: Draft = {
        tool: "save_course",
        args: {
          intent: "create",
          currency: "RON",
          pricePerSession: 5000,
          name: "Tenis",
          schedule: [{ weekday: 3, start: "17:30", end: "20:00" }],
        },
      };
      const original = structuredClone(course);
      assertEquals(
        (await turn("Schimbă prețul la 15,50 lei", course)).draft?.args,
        { ...course.args, pricePerSession: 1550 },
      );
      assertEquals(
        (await turn("Mai bine la 6 și un sfert seara", course)).draft?.args,
        {
          ...course.args,
          schedule: [{ weekday: 3, start: "18:15", end: "20:00" }],
        },
      );
      assertEquals(course, original);
      const camp: Draft = {
        tool: "save_camp",
        args: {
          intent: "create",
          title: "Vara",
          capacity: 30,
          currency: "RON",
          depositMode: "PERCENT",
          depositValue: 25,
          pending: { tariff: 160000 },
        },
      };
      const before = structuredClone(camp);
      assertEquals((await turn("Avans de 1 000 lei", camp)).draft?.args, {
        ...camp.args,
        depositMode: "FIXED",
        depositValue: 100000,
      });
      for (
        const message of [
          "Reducere 10% pentru frați",
          "Avans de 1 600 lei",
          "Avans de 0 lei",
          "20% sau 30%",
        ]
      ) {
        const r = await turn(message, camp);
        assert(r.needsInput && !r.draft && !r.cancelled);
        assertEquals(camp, before);
      }
      const stop = await turn("Nu mai vreau să o salvez", camp);
      assert(stop.cancelled && !stop.draft);
      assertEquals(camp, before);
    },
  );
  const turn = (message: string, draft?: Draft) =>
    plan({ message, draft, context: [], locationId: null }, {
      reserve: fail,
      settle: fail,
    }, { role });
  Deno.test(
    role + " successive natural course turns without model or labels",
    async () => {
      const first = await turn("fa-mi un curs de inot luni la 18 la Sala Mare");
      assert(first.needsInput && first.draft);
      assertThrows(() => selectProposal(first, 0));
      const second = await turn(
        "de fapt marti, tot la aceeasi ora",
        first.draft,
      );
      const third = await turn("pune-l la 50 de lei", second.draft);
      assertEquals(third.draft?.args.pending, {
        weekday: 2,
        start: "18:00",
        location: "Sala Mare",
        sport: "inot",
      });
      assertEquals(third.draft?.args.pricePerSession, 5000);
      const fourth = await turn("mai bine miercurea, ora ramane", third.draft);
      const fifth = await turn("sa fie 65 lei sedinta", fourth.draft);
      const sixth = await turn("până la 19:15", fifth.draft);
      assertEquals(sixth.draft?.args.schedule, [{
        weekday: 3,
        start: "18:00",
        end: "19:15",
      }]);
      assertEquals(sixth.draft?.args.pricePerSession, 6500);
      assertEquals(
        (await turn("mai bine mercuri sau joi", sixth.draft)).draft,
        undefined,
      );
      assertEquals(
        (await turn("Șterge-o pe cea de luni", first.draft)).draft,
        undefined,
      );
      assertEquals(
        (await turn("las-o balta, nu publica nimic", fifth.draft)).cancelled,
        true,
      );
    },
  );
  Deno.test(
    role + " camp fractions, incomplete tariff, cancellation and ambiguity",
    async () => {
      const a = await turn("Fă o tabără de 1.500 lei cu avans 30%");
      assert(a.reply.includes("avans 450"));
      const b = await turn("mai bine 20%, restul la fel", a.draft);
      assert(b.reply.includes("avans 300, rest 1200"));
      assert((await turn("Nu o mai salva", b.draft)).cancelled);
      const c = await turn("1600 de lei la tabăra de vară. Un sfert în avans");
      assertEquals(c.draft?.args.depositValue, 25);
      assertEquals(c.draft?.args.locationText, undefined);
      const d = await turn("scuze, doar o cincime inainte", c.draft);
      assert(d.reply.includes("avans 320, rest 1280"));
      assertEquals((await turn("20% sau 25%", d.draft)).draft, undefined);
      assertEquals((await turn("100%", d.draft)).draft, undefined);
      assertEquals((await turn("1 500 lei", d.draft)).draft?.args.pending, {
        tariff: 150000,
      });
    },
  );
  Deno.test(
    role + " activity creation and targeted correction match MCP",
    async () => {
      const args = {
        intent: "create",
        sportId: id,
        heroFileId: id,
        locationId: id,
        ...(role === "CLUB" ? { coachId: id } : {}),
      };
      const a = await turn(
        "activitate de tenis pe 2027-01-03 la 17 până la 18 cu 75 lei",
        { tool: "save_activity", args },
      );
      assert(a.draft && !a.needsInput);
      const b = await turn("mai bine 60 de lei", {
        tool: "save_activity",
        args: { intent: "update", id },
      });
      assertEquals(b.draft?.args, {
        id,
        intent: "update",
        price: 6000,
      });
      for (const d of [a.draft, b.draft!]) {
        const { intent, heroFileId, ...rest } = d.args;
        const tool = allTools.find((t) => t.name === intent + "_activity");
        assert(tool && tool.roles.includes(role));
        tool.input.strict().parse(
          heroFileId ? { ...rest, heroImageUrl: "motion:" + heroFileId } : rest,
        );
      }
      await assertRejects(() =>
        turn("50 lei", { tool: "save_activity", args: { intent: "update" } })
      );
      if (role === "COACH") {
        await assertRejects(() =>
          turn("50 lei", {
            tool: "save_activity",
            args: { ...args, coachId: id },
          })
        );
      }
      await assertRejects(() => turn("50 lei copilul Ion Popescu", a.draft));
    },
  );
  Deno.test(role + " grouped money and model patch limited to title", () => {
    const prior: Draft = {
      tool: "save_camp",
      args: {
        intent: "update",
        id,
        currency: "RON",
        depositMode: "PERCENT",
        depositValue: 30,
      },
    };
    const op = {
      tool: prior.tool,
      intent: "update" as const,
      args: JSON.stringify({
        title: "Nou",
        currency: "EUR",
        depositMode: "FIXED",
      }),
      usePreference: false,
    };
    assertEquals(
      propose(op, role, null, prior, "Schimbă doar titlul în Nou").draft.args,
      { ...prior.args, title: "Nou" },
    );
    for (const space of [" ", "\u00a0", "\u202f"]) {
      const msg = "Curs 1" + space + "500 lei";
      const make = (pricePerSession: number) =>
        propose(
          {
            ...op,
            tool: "save_course",
            intent: "create",
            args: JSON.stringify({ pricePerSession, currency: "RON" }),
          },
          role,
          null,
          undefined,
          msg,
        );
      assertThrows(() => make(50000));
      assertEquals(make(150000).draft.args.pricePerSession, 150000);
    }
  });
}
