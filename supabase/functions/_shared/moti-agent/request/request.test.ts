import { deepStrictEqual as eq, ok } from "node:assert/strict";
import { stopReason } from "../offer-guard.ts";
import { openWords } from "../outgoing.ts";
import { offerRequest } from "./offer-request.ts";
import { corrected } from "./spelling.ts";

for (
  const [message, expected] of [
    ["muta cursl pe joi", "muta cursul pe joi"],
    ["adauga 12 loucri", "adauga 12 locuri"],
    ["Schmibă prețul la 50 lei", "Schimbă prețul la 50 lei"],
    ["antrenamnet miercrui la 18", "antrenament miercuri la 18"],
  ]
) {
  Deno.test("corrected: " + message, () => {
    eq(corrected(message), expected);
    eq(stopReason(offerRequest(message).message), undefined);
  });
}
Deno.test("names, titles and quotes are never corrected", () => {
  for (
    const message of [
      "Marta la 18",
      "marta la 18",
      "ilie la 18",
      "saara la 18",
      "cursul lui Vineru",
      "Muta cursul lui crus",
      "Pune-o pe Crus la curs",
      "Redenumește cursul în crus",
      "Pune titlul „crus de inot”",
      "Pune descrierea: crus de inot marit",
      "am marit pretul",
    ]
  ) eq(corrected(message), message);
  eq(corrected("crus la 18", ["Crus"]), "crus la 18");
  eq(corrected("cursul de marti"), "cursul de marti");
  ok(openWords.has("marti"));
});
