import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.177.0/testing/asserts.ts";
import {
  createMotiHandler,
  type MotiDeps,
  type Reservation,
} from "./handler.ts";
import { buildModelRequest } from "./model.ts";
import { guidesForRole } from "../_shared/moti/catalog.ts";
import { asksAboutOfferFeedback } from "../_shared/moti/feedback-scope.ts";

const OFF_TOPIC = [
  "Am un feedback la aplicație",
  "Cum las o recenzie?",
  "Ce părere ai despre aplicație?",
  "Vreau un review la cont",
  "Cum trimit feedback echipei Motion?",
  "Cum dau feedback unui copil?",
  "Review la contul Stripe",
  "Vreau să las un feedback părintelui",
  "Am o părere despre aplicația Motion",
];

const ON_TOPIC = [
  "Unde citesc ce note mi-au dat familiile?",
  "Cum văd evaluările primite pentru curs?",
  "Ce zic părinții de tabăra mea?",
  "Cum ascund o părere?",
  "Unde citesc ce note au dat familiile pentru tabăra clubului?",
  "Ce păreri am primit la tabără?",
  "Ce zic părinții despre Tabăra Motion?",
  "Unde văd părerile la cursul Motion Kids?",
  "Le trimit părinților formularul de păreri?",
  "Ce note îmi dau părinții la curs?",
  "Ce scriu părinții despre tabără?",
];

function handlerAnswering(guideId: string) {
  const role = guideId.startsWith("club.") ? "CLUB" : "COACH";
  const logs: Record<string, unknown>[] = [];
  const deps: MotiDeps = {
    authenticate: () => Promise.resolve("user-1"),
    activeRole: () => Promise.resolve(role),
    ownsClub: () => Promise.resolve(false),
    isScreen: () => true,
    guidesForRole: (role) => guidesForRole(role),
    looksSensitive: () => false,
    config: () => ({
      enabled: true,
      apiKey: "test-key",
      baseUrl: "https://model.test/v1/",
    }),
    reserve: () =>
      Promise.resolve({
        status: "ok",
        callId: "call-1",
        month: "2026-12-01",
        usedMicroUsd: 1,
        capMicroUsd: 5_000_000,
        alert: false,
      } as Reservation),
    settle: () => Promise.resolve(),
    keep: () => Promise.resolve(),
    stopMonth: () => Promise.resolve(),
    fetch: () =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            status: "completed",
            output: [{
              type: "message",
              content: [{
                type: "output_text",
                text: JSON.stringify({ status: "match", guideId }),
              }],
            }],
            usage: { input_tokens: 900, output_tokens: 12 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    log: (event) => logs.push(event),
  };
  return { handler: createMotiHandler(deps), logs };
}

async function ask(question: string, guideId = "coach.feedback") {
  const { handler, logs } = handlerAnswering(guideId);
  const response = await handler(
    new Request("https://example.test/moti-guide", {
      method: "POST",
      headers: { Authorization: "Bearer token" },
      body: JSON.stringify({ question, screen: "dashboard" }),
    }),
  );
  return { body: await response.json(), logs };
}

Deno.test("app, account and leave-a-review questions never get the feedback guide", async () => {
  for (const question of OFF_TOPIC) {
    assert(!asksAboutOfferFeedback(question), question);
    const { body, logs } = await ask(question);
    assertEquals(body, { status: "none" }, question);
    assertEquals(logs.at(-1), {
      event: "moti_guide",
      outcome: "feedback_out_of_scope",
      role: "COACH",
    });
    assertEquals((await ask(question, "club.feedback")).body, {
      status: "none",
    }, question);
  }
});

Deno.test("parents' feedback on camps and courses keeps the feedback guide", async () => {
  for (const question of ON_TOPIC) {
    assert(asksAboutOfferFeedback(question), question);
    assertEquals((await ask(question)).body, {
      status: "match",
      guideId: "coach.feedback",
    }, question);
    assertEquals((await ask(question, "club.feedback")).body, {
      status: "match",
      guideId: "club.feedback",
    }, question);
  }
});

Deno.test("the scope check touches only the feedback guide", async () => {
  assertEquals(
    (await ask("Am un feedback la aplicație", "coach.announcement-new")).body,
    {
      status: "match",
      guideId: "coach.announcement-new",
    },
  );
});

Deno.test("the model instructions name the off-topic feedback examples", () => {
  const instructions = String(
    buildModelRequest("x", "dashboard", []).instructions,
  );
  for (const question of OFF_TOPIC.slice(0, 4)) {
    assert(instructions.includes(question), question);
  }
});
