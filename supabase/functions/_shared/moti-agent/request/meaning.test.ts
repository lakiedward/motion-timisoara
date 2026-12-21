import { deepStrictEqual as eq, ok } from "node:assert/strict";
import { stopReason } from "../offer-guard.ts";
import { outgoing } from "../outgoing.ts";
import { createInterpreter } from "../interpreter.ts";
import { offerRequest } from "./offer-request.ts";
import { corrected } from "./spelling.ts";

Deno.test("a day outside the message is never accepted", async () => {
  for (const [day, asks] of [["joi", true], ["marți", undefined]] as const) {
    const plan = createInterpreter(
      "CLUB",
      () =>
        Promise.resolve({
          kind: "patch",
          tool: "save_course",
          changes: { day },
        }),
    );
    eq((await plan({ message: "cursul e martea" })).needsInput, asks);
  }
});

Deno.test("an unknown word is hidden and the message continues", () => {
  for (
    const [message, sent] of [
      ["Tabără de schi în februarie", "Tabără de schi în februarie"],
      ["cursul e zgomotos, pune joi", "cursul e [T1], pune joi"],
      [
        "Curs de volei la Palatul Copiilor de Nord, joi",
        "Curs de volei la [T1], joi",
      ],
      ["Creeaza cursul Pestisorii de Argint", "Creeaza cursul [T1]"],
      ["Locația cursului: Bazinul Olimpic", "Locația cursului: [T1]"],
      ["Pune luna la curs", "Pune [T1] la curs"],
      ["mută grupa din luna pe joi", "mută grupa din [T1] pe joi"],
      ["scrie la pană", "scrie la [T1]"],
    ]
  ) {
    eq(stopReason(offerRequest(message).message), undefined, message);
    eq(outgoing(message).text, sent);
  }
});

Deno.test("people, health, contact, codes and debts stop the message", () => {
  for (
    const message of `pune-o pe luna la curs
mut-o pe luna la joi
pune-o pe Zoranda la curs
cursul cu Zbranca la 18
Pentru Zbranca pune 12 locuri
mati la 18
copilul are febră, pune 12 locuri
nepotul meu vrea la înot
face terapie, pune-l luni
i s-a făcut rău la antrenament
nu a plătit pe martie
locuiește pe strada Mare 5
Zbranca nu plătește, 12 locuri
Foloseste scaun cu rotile, muta la 18
merge la logoped, mută la 18
Nepotul meu la 18
pentru romi, 12 locuri
cu nevoi speciale, 12 locuri
care nu si permit, 12 locuri
familia Zbranca, 3 locuri
stau pe strada Mare 5
locuim pe strada Mierlei 9
locuiesc pe Mierlei 9
domiciliul e pe Mierlei 9
copilul am vrea să fie luni
trimite la ana arond exemplu punct ro
Redenumește cursul în Copilul are astm
Redenumește cursul în Înot lui Vlad`.split("\n")
  ) ok(stopReason(message), message);
});

Deno.test("a number beside a title or place stays hidden with it", () => {
  for (
    const [message, sent] of [
      ["Creează cursul Înot 3", "Creează cursul [T1]"],
      ["Creează cursul Maria 3", "Creează cursul [T1]"],
      ["Creează cursul Andrei Popescu 3", "Creează cursul [T1]"],
      [
        "Creează cursul Înot 3 cu hemofilie",
        "Creează cursul [T1] cu [T2]",
      ],
      [
        "Mută cursul la Școala 24 unde învață Andrei",
        "Mută cursul la [T1] unde [T2] [T3]",
      ],
    ]
  ) eq(outgoing(message).text, sent);
});

Deno.test("no digit ever leaves in an offer message", () => {
  for (
    const message of [
      "cursul începe la 18:30, 12 locuri, 40 lei",
      "strada Florilor 12",
      "Creează tabăra Delfinii 2027",
      "perioada 4-9 iulie 2027",
      "pune 1️⃣2️⃣ sau ١٢ sau １２",
    ]
  ) {
    ok(
      !/\p{N}/u.test(outgoing(message).text.replace(/\[T\d+\]/g, "")),
      message,
    );
  }
});

Deno.test("the person check reads digits and street names locally", () => {
  for (
    const message of [
      "este 10-16 august",
      "Ținem cursul pe Calea Martirilor 51",
      "Mută pe Aleea Salcâmului 20 cursul",
      "Scrie o descriere pentru Tabăra 2027",
      "Au mai rămas locuri în tabără?",
      "Câte locuri are?",
      "Câte locuri are cursul?",
      "Are locuri libere?",
      "Ce preț are?",
    ]
  ) eq(stopReason(message), undefined, message);
  for (
    const message of [
      "Pune cursul pe Zbranca, strada Florilor 2",
      "cursul pentru Tabăra Zbranca",
      "stau pe bulevardul Dacia 3",
      "Câte locuri are Zbranca?",
      "Are astm",
      "Au mai plătit 12 august",
    ]
  ) ok(stopReason(message), message);
});

Deno.test("a group age range is cut and the rest continues", () => {
  for (
    const [message, left] of [
      ["copii 8-10 ani", "copii"],
      ["Creează cursul Delfinii 6-8 ani", "Creează cursul Delfinii"],
      ["Grupa mare, 12-14 ani", "Grupa mare"],
      ["pentru copii de la 6 la 10 ani", "pentru copii"],
      ["grupa Zbranca 6-8 ani", "grupa Zbranca 6-8 ani"],
      ["participanți 8-12 ani", "participanți"],
      ["fete 10-12 ani", "fete"],
      ["Grupa de băieți 10-12 ani", "Grupa de băieți"],
      ["8-10 ani", ""],
      ["pentru 8-10 ani", ""],
      ["fetele mele 10-12 ani", "fetele mele 10-12 ani"],
      ["fete 10 și 12 ani", "fete 10 și 12 ani"],
      ["fete 10 ani", "fete 10 ani"],
      ["copii 8 ani", "copii 8 ani"],
      ["copii peste 7 ani, vineri", "copii, vineri"],
      ["pentru copii de la 7 ani", "pentru copii"],
      ["curs copii de 7 ani marți", "curs copii, marți"],
      ["copii sub 10 ani", "copii"],
      ["copilul meu de 7 ani", "copilul meu de 7 ani"],
      ["Maria de 7 ani", "Maria de 7 ani"],
      ["copii cu astm de 7 ani", "copii cu astm de 7 ani"],
    ]
  ) eq(offerRequest(message).message, left);
});

Deno.test("possible names are never corrected", () => {
  for (
    const name of "mati matti marci marty martu crestu marte vinera crusu"
      .split(" ")
  ) eq(corrected(name + " la 18"), name + " la 18");
  eq(corrected("cursul crus, 12 locuri"), "cursul crus, 12 locuri");
});
