import type { RenderedEmail } from "../_shared/subscription-email-templates.ts";
import { MAX_ATTEMPTS, type PendingChild, type ReminderStore, runHealthReminders } from "./run.ts";
import { renderHealthReminder } from "./template.ts";

function equal(actual: unknown, expected: unknown, label = "Values differ") {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function assert(condition: unknown, label: string) {
  if (!condition) throw new Error(label);
}

const NOW = new Date("2027-01-10T08:05:00Z");
const day = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString();

interface LogRow {
  status: string;
  attempts: number;
}

function memoryStore(pending: PendingChild[], parents: Record<string, { email: string | null; active: boolean }>) {
  const log = new Map<string, LogRow>();
  const store: ReminderStore = {
    pendingDue: (before, after) =>
      Promise.resolve(pending.filter((row) => row.deleteAfter <= before && row.deleteAfter > after)),
    parent: (parentId) => Promise.resolve(parents[parentId] ?? { email: null, active: false }),
    claim(parentId) {
      const row = log.get(parentId);
      if (!row) {
        log.set(parentId, { status: "PENDING", attempts: 1 });
        return Promise.resolve({ parentId });
      }
      if (row.status !== "FAILED" || row.attempts >= MAX_ATTEMPTS) return Promise.resolve(null);
      log.set(parentId, { status: "PENDING", attempts: row.attempts + 1 });
      return Promise.resolve({ parentId });
    },
    finish(claim, result) {
      log.get(claim.parentId)!.status = result.status;
      return Promise.resolve();
    },
  };
  return { store, log };
}

function recordingSender(failFor = new Set<string>()) {
  const sent: { to: string; email: RenderedEmail; key: string }[] = [];
  return {
    sent,
    sender: {
      send(to: string, email: RenderedEmail, key: string) {
        if (failFor.has(to)) return Promise.reject(new Error("Resend 500: down"));
        sent.push({ to, email, key });
        return Promise.resolve({ id: `msg-${sent.length}` });
      },
    },
  };
}

const pending: PendingChild[] = [
  { childId: "c-ana", parentId: "p1", childName: "Ana Maria Pop", deleteAfter: day(6) },
  { childId: "c-mihai", parentId: "p1", childName: "Mihai Pop", deleteAfter: day(6) },
  { childId: "c-ioana", parentId: "p2", childName: "Ioana", deleteAfter: day(3) },
  { childId: "c-later", parentId: "p3", childName: "Radu", deleteAfter: day(20) },
  { childId: "c-gone", parentId: "p4", childName: "Vlad", deleteAfter: day(-1) },
];
const parents = {
  p1: { email: "p1@example.test", active: true },
  p2: { email: "p2@example.test", active: true },
  p3: { email: "p3@example.test", active: true },
  p4: { email: "p4@example.test", active: true },
};
const options = { mode: "live" as const, allowed: new Set<string>(), siteUrl: "https://motionromania.ro", now: NOW };

Deno.test("one email per parent lists every affected child and is never sent twice", async () => {
  const { store, log } = memoryStore(pending, parents);
  const { sender, sent } = recordingSender();
  equal(await runHealthReminders({ ...options, store, sender }), {
    mode: "live", parents: 2, sent: 2, skipped: 0, failed: 0,
  });
  equal(sent.map((item) => [item.to, item.key]), [
    ["p1@example.test", "health-consent-reminder:p1"],
    ["p2@example.test", "health-consent-reminder:p2"],
  ]);
  equal(sent[0].email.subject, "Datele de sănătate pentru Ana și Mihai se șterg pe 16 ianuarie 2027");
  equal(sent[1].email.subject, "Datele de sănătate pentru Ioana se șterg pe 13 ianuarie 2027");
  assert(sent[0].email.text.includes("https://motionromania.ro/account/child/c-ana"), "link to the first child");
  assert(sent[0].email.text.includes("https://motionromania.ro/account/child/c-mihai"), "link to the second child");
  assert(sent[0].email.text.includes("Deschide fișa: Mihai"), "per-child link label");
  assert(sent[0].email.text.includes("siguranța copiilor"), "plural safety line");
  equal(await runHealthReminders({ ...options, store, sender }), {
    mode: "live", parents: 2, sent: 0, skipped: 0, failed: 0,
  });
  equal(sent.length, 2, "A second run sends nothing");
  equal([...log.keys()], ["p1", "p2"], "Only parents inside the 7-day window are logged");
});

Deno.test("a failed send is retried on a later run, at most three times", async () => {
  const { store, log } = memoryStore([pending[2]], parents);
  const failing = recordingSender(new Set(["p2@example.test"]));
  for (let run = 0; run < 4; run++) await runHealthReminders({ ...options, store, sender: failing.sender });
  equal(log.get("p2"), { status: "FAILED", attempts: MAX_ATTEMPTS });
  const working = recordingSender();
  await runHealthReminders({ ...options, store, sender: working.sender });
  equal(working.sent.length, 0, "No send after the last attempt");
});

Deno.test("off mode and a missing sender send nothing and log nothing", async () => {
  const { store, log } = memoryStore(pending, parents);
  const { sender, sent } = recordingSender();
  await runHealthReminders({ ...options, mode: "off", store, sender });
  await runHealthReminders({ ...options, store, sender: null });
  equal([sent.length, log.size], [0, 0]);
});

Deno.test("test mode sends only to allowed addresses and keeps the others for live", async () => {
  const { store, log } = memoryStore(pending, parents);
  const { sender, sent } = recordingSender();
  const summary = await runHealthReminders({
    ...options, mode: "test", allowed: new Set(["p2@example.test"]), store, sender,
  });
  equal([summary.sent, summary.skipped, sent.map((item) => item.to)], [1, 1, ["p2@example.test"]]);
  equal(log.has("p1"), false, "A parent outside the test list is not marked as handled");
});

Deno.test("an inactive parent or one without email is marked once and skipped", async () => {
  const { store, log } = memoryStore([pending[2]], { p2: { email: "p2@example.test", active: false } });
  const { sender, sent } = recordingSender();
  await runHealthReminders({ ...options, store, sender });
  await runHealthReminders({ ...options, store, sender });
  equal([sent.length, log.get("p2")?.status], [0, "SKIPPED"]);
});

Deno.test("the email carries no health data and dates are in Romanian time", () => {
  const email = renderHealthReminder({
    children: [{ id: "c-1", firstName: "Ana" }],
    deleteAfter: "2027-01-22T23:30:00Z",
    siteUrl: "https://motionromania.ro/",
  });
  equal(email.subject, "Datele de sănătate pentru Ana se șterg pe 23 ianuarie 2027");
  for (const body of [email.text, email.html]) {
    assert(body.includes("Deschide fișa copilului"), "single child link label");
    assert(body.includes("https://motionromania.ro/account/child/c-1"), "child link");
    assert(body.includes("Copilul rămâne înscris"), "single child wording");
    assert(body.includes("https://motionromania.ro/confidentialitate"), "privacy link");
    assert(!/arahide|astm|vegetarian|gluten/i.test(body), "no health content");
  }
  assert(email.html.includes("<strong>Dau acordul</strong>"), "bold button name");
  assert(email.html.includes("<strong>23 ianuarie 2027</strong>"), "bold deletion date");
});

Deno.test("names are escaped in the HTML body", () => {
  const email = renderHealthReminder({
    children: [{ id: "c-1", firstName: "<b>Ana</b>" }],
    deleteAfter: "2027-01-22T10:00:00Z",
    siteUrl: "https://motionromania.ro",
  });
  assert(!email.html.includes("<b>Ana</b>") && email.html.includes("&lt;b&gt;Ana&lt;/b&gt;"), "escaped name");
});
