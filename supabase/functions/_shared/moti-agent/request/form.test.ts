import { deepStrictEqual as eq, ok } from "node:assert/strict";
import { asksNumber, asksOffer, formAnswer, formOnly } from "./form.ts";
import { chosenDay } from "./weekday.ts";

const wrong = (list: string, expected: boolean) =>
  list.split("\n").filter((message) => formOnly(message) !== expected);

Deno.test("price, seats, advance and hours always go to the form", () => {
  eq(
    wrong(
      `mărește prețul
fă-l gratuit
pune-l o mie
50 lei
începem mai devreme
fă avansul un sfert
fără avans
Mută la 19
Și dacă începem la 19?
Ce ar fi să începem la 19?
se termină la 20
ora 18:30
la șapte seara
începe la șaișpe
pe marți la 18
pe la nouă
îi lăsăm degeaba
la nouă începe
fă grupa mai mică
mai adaugă câteva locuri
dublează locurile
o duzină
reducere 10% la al doilea copil
Nu schimba ora, ci prețul
Lasă prețul la 50 lei
scurtează ședința
decalează cursul
schimbă programul
１２ locuri
pune 1️⃣2️⃣
la ½
tabăra începe pe 12 iulie la 9
Mută cursul la Sala 2 la 18
Mută cursul la Sala Mare 18
Mută cursul la Sala 2, 12 locuri
Redenumește cursul în Delfinii și pune 12 locuri
Redenumește cursul în Înot 40 lei
cursul începe la 20, nu?
cursul începe la 19, da?
arată programul, cursul începe la 19
arată programul cursul începe la 19
Ce am luni și cursul începe la șapte
Cursul de luni e la 18?
începe seara, da?
Cât costă? Pune 50
Cât costă, 50?
Câte locuri sunt? Mai fă două
E mai ieftin?
Ce zici de 19?
ce am luni cursul începe la 19
Ce preț pun?
Creează cursul Tenis 40 lei
Creează cursul Tenis 10, 12 locuri
Mută cursul Tenis 18
Tabăra Delfinii 2027 costă 900
pune 2027
perioada 4-9 iulie, 300 lei
în 12 august la zece
Mută de la 18 pe 12 iulie
5 zile la 900
de trei ori pe săptămână la 18
copii 8-10 ani, 40 lei
strada Florilor 12, 12 locuri
strada Florilor 12 la 18
strada Florilor, 19
mută pe bulevardul Dacia la 19
maxim grupa 9
pune treijcinci
fă lecția mai scurtă
Pune 2027
Pune descrierea: Lecții vesele. Prețul 50
Creează cursul Judo circa 40
Cum schimb prețul?
Nu mai costă nimic
să nu plătească nimeni
nimeni nu plătește
nu cerem nimic
nu mai luăm nimic
intrarea e liberă
fără plată
la numărul nouă
strada Macilor, nouă
Pune descrierea: Lecții vesele. Pune 12 locuri
Pune descrierea „Lecții vesele” și prețul 50`,
      true,
    ),
    [],
  );
});

Deno.test("numbers in titles, places and questions stay in the chat", () => {
  eq(
    wrong(
      `Redenumește cursul în Înot 3
Pune titlul „Înot 3” și ziua joi
Titlul: Copii 5-7 ani
Creează cursul Înot 3
Mută cursul la Sala 2
Locația e Școala 24
Locația: Strada Florilor nr. 12
Mută cursul la Arena Trei Stejari
Mută cursul la Costa Verde
Pune descrierea: 12 ateliere vesele, câte 50 de minute
La ce oră am antrenament luni?
Ce am luni dimineața?
Am antrenament marți la 18?
mută cursul pe joi
Nu schimba prețul, doar titlul: Delfinii
Lasă prețul așa și schimbă titlul în Delfinii
Fă o tabără ca în 2025
Mută cele două cursuri pe joi
Scrie o descriere mai lungă
Reprogramează cursul pe joi
Cât costă înscrierea?
Câte locuri mai sunt?
Care e prețul și avansul?
Vreau să știu cât costă tabăra
Cât costă tabăra Delfinii 2027?
Ce reduceri aveți?
Ce am luni dimineața și seara?
Creează cursul Tenis 10
Creează un curs Robotică 12
Mută cursul Tenis 10 pe joi
Tabăra Delfinii 2027
perioada 4-9 iulie
în 12 august
din 3 iulie până pe 8 iulie
între 1 și 15 august
tabăra începe pe 12.07.2027
5 zile la mare
două săptămâni în august
de trei ori pe săptămână
clasele 1-4
Fă o tabără nouă, Munte 2027
Adaugă activitatea Baschet 3x3
Creează cursul Dans modern 7
Cine vede prețul?
Cum văd prețul?
Cum aflu câte locuri mai sunt?
strada Macilor, la numărul nouă
copii 8-10 ani
grupa 8-10 ani
Mută cursul pe bulevardul Dacia nr. 12, bl. 4, sc. B
Adresa este Piața Unirii 3A
nu umbla la ore, doar pune titlul Broscuțele
Renunț`,
      false,
    ),
    [],
  );
});

Deno.test("the answer separates a mixed request and keeps the draft", () => {
  const draft = { tool: "save_course", args: { capacity: 8 } };
  const plain = formAnswer("Pune 12 locuri", draft);
  eq(plain.draft, draft);
  ok(plain.draft !== draft);
  ok(plain.form && plain.needsInput);
  ok(!plain.reply.includes("Scrie separat"));
  for (
    const message of [
      "Titlul: Delfinii, 12 locuri",
      "pe marți la 18",
      "Schimbă locația în Arena și prețul",
    ]
  ) ok(formAnswer(message).reply.includes("Scrie separat"), message);
  eq("draft" in formAnswer("Pune 12 locuri"), false);
});

Deno.test("a model answer with a number field is recognised", () => {
  for (
    const key of [
      "time",
      "capacity",
      "price",
      "percent",
      "schedule",
      "startTime",
      "endTime",
      "pricePerSession",
      "depositMode",
      "depositValue",
    ]
  ) {
    eq(asksNumber({ kind: "patch", changes: { name: "A", [key]: 1 } }), true);
    eq(asksNumber({ kind: "clarify", field: key }), true);
  }
  eq(asksNumber({ kind: "patch", changes: { name: "A" } }), false);
  eq(asksNumber({ kind: "clarify", field: "choice" }), false);
  eq(asksNumber(undefined), false);
});

Deno.test("only a pure question about values gets the local answer", () => {
  for (
    const [message, expected] of [
      ["Cât costă cursul?", true],
      ["Salut, câte locuri mai sunt?", true],
      ["Cum văd avansul?", true],
      ["Care e prețul și avansul?", true],
      ["Cât costă? Mută pe joi", false],
      ["Cât costă? Pune titlul Delfinii", false],
      ["Lasă prețul", false],
      ["Ce program am joi?", false],
      ["Mută pe joi", false],
    ] as const
  ) eq(asksOffer(message), expected, message);
});

Deno.test("only one wanted day is accepted", () => {
  for (
    const [message, day, creating, expected] of [
      ["Schimbă ziua din luni în joi", "joi", false, true],
      ["Schimbă ziua din luni în joi", "luni", false, false],
      ["Mută cursul de luni pe joi", "joi", false, true],
      ["Mută cursul de luni pe joi", "luni", false, false],
      ["Pune miercuri în loc de marți", "miercuri", false, true],
      ["Pune miercuri în loc de marți", "marți", false, false],
      ["Pune cursul luni și miercuri", "luni", false, false],
      ["Redenumește cursul de luni", "luni", false, false],
      ["Creează cursul de luni", "luni", true, true],
      ["cursul e martea", "marți", false, true],
      ["cursul e martea", "joi", false, false],
    ] as const
  ) eq(chosenDay(message, day, creating), expected, message + " " + day);
});
