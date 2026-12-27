import { deepStrictEqual as eq, ok, throws } from "node:assert/strict";
import { openWords, outgoing } from "./outgoing.ts";

const fold = (v: string) =>
  v.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const names =
  `Adela Adrian Alex Alexandra Alexandru Alin Alina Ana Anca Andra Andreea
  Andrei Anton Antonia Aurel Aurelia Bianca Bogdan Camelia Carina Carmen
  Catalin Catalina Cezar Ciprian Claudia Claudiu Constantin Cornel Corina
  Cosmin Costin Crina Crin Cristian Cristina Dan Dana Daniel Daniela Daria
  Darius David Delia Denis Denisa Diana Doina Dorin Dragos Dumitru Eduard
  Elena Elisa Emil Emilia Emma Eric Eva Fabian Felicia Felix Filip Flavius
  Florentina Florin Floare Gabriel Gabriela George Georgiana Gheorghe Grigore
  Horia Iacob Ilie Ileana Ilinca Ina Ion Ioan Ioana Ionel Ionut Irina Iris
  Iulia Iulian Ivan Jana Laura Laurentiu Larisa Lavinia Leon Lia Lidia Liviu
  Livia Luca Lucia Lucian Madalina Magda Maia Marc Marcel Marcu Maria
  Marian Mariana Marin Marina Marius Matei Maya Mihai Mihaela Mihail Mircea
  Mirela Monica Nadia Natalia Nelu Nicolae Nicoleta Nora Octavian Oana Olga
  Olivia Ovidiu Patricia Patrick Paul Paula Petra Petre Petru Radu Raluca
  Rares Raul Razvan Rebeca Robert Roberta Roman Roxana Ruxandra Sabina Sara
  Sebastian Serban Silvia Silviu Simona Simina Sofia Sonia Sorin Stefan
  Stefania Stelian Teodor Teodora Theo Tiberiu Toma Traian Tudor Valentin
  Valentina Vasile Vera Victor Victoria Viorel Viorica Vlad Vladimir Zoe
  Albu Barbu Bucur Ceausu Ciobanu Cojocaru Croitoru Dinu Dobre Dumitrescu
  Georgescu Iliescu Ionescu Lazar Lungu Marchis Mare Mocanu Moldovan Munteanu
  Neagu Negru Nistor Oprea Pop Popa Popescu Rosu Rusu Sandu Stan Stoica Stroe
  Ungureanu Voicu`.split(/\s+/);

Deno.test("common first and last names are never readable words", () => {
  eq(names.filter((n) => openWords.has(fold(n))), []);
});

for (
  const [message, expected] of [
    ["Pune 12 locuri", "Pune [T1] locuri"],
    ["Mută cursul marți la 18:30", "Mută cursul marți la [T1]:[T2]"],
    ["Prețul e 15,50 lei, avans 25%", "Prețul e [T1],[T2] lei, avans [T3]%"],
    ["Redenumește grupa în Delfinii", "Redenumește grupa în [T1]"],
    ["Vreau un curs luni la Sala Mare", "Vreau un curs luni la [T1]"],
    ["Pune-o pe ana popescu la curs", "Pune-o pe [T1] la curs"],
    ["Popescu Ana-Maria, 12 locuri", "[T1], [T2] locuri"],
    ["Cursul lui Adnrei și al Anei", "Cursul lui [T1] și al [T2]"],
    ["PUNE 12 LOCURI PENTRU IOANA", "PUNE [T1] LOCURI PENTRU [T2]"],
    ["Pune 12 locuri, s\u0103\u200bndu", "Pune [T1] locuri, [T2]"],
    ["Cursul lui An-drei.", "Cursul lui [T1]."],
    ["Cursul lui Cos.min", "Cursul lui [T1]"],
    ["Cursul lui I l a r i o n", "Cursul lui [T1]"],
    ["Cursul lui \u0410na", "Cursul lui [T1]"],
    ["are astm și alergie la arahide", "are [T1] și [T2] la [T3]"],
    ["născută 12.03.2015", "[T1]"],
    ["Pune 12 locuri 0712 345 678", "Pune [T1] locuri [T2]"],
    ["Cod 1234567, 2016", "[T1], [T2]"],
    ["Pune 2000 lei", "Pune [T1] lei"],
    ["Pune 12 locuri 🙂", "Pune [T1] locuri [T2]"],
    ["ne mutăm pe strada Salcâmilor 31", "ne mutăm pe [T1]"],
    ["pe strada mare 5 de joi", "pe [T1] de joi"],
    ["pe Salcâmilor 31", "pe [T1]"],
    ["Casa mea e pe strada Macilor 11", "[T1] e pe [T2]"],
    ["Mergem pe strada Macilor 4 la Ioana acasă", "Mergem pe [T1] la [T2]"],
    ["strada Macilor, la numărul nouă", "[T1]"],
    ["la numărul nouă pe strada Macilor", "la [T1]"],
    ["nr. nouă, bloc nouă", "[T1], [T2]"],
    ["strada Macilor, nouă", "[T1]"],
    ["la numărul șapte, pe Macilor", "la numărul [T1], pe [T2]"],
    [
      "Creează cursul Maria doisprezece iulie",
      "Creează cursul [T1] [T2]",
    ],
    ["Titlul: Maria, nouă iulie", "Titlul: [T1], [T2]"],
    ["Maria din doi mai", "[T1] din [T2]"],
    ["cursul Maria iulie nouă", "cursul [T1] [T2]"],
    ["între trei și opt august Maria", "[T1] [T2]"],
    ["Creează cursul Înot 12 iulie", "Creează cursul [T1] [T2]"],
    ["o grupă nouă", "o grupă nouă"],
    ["Locația nouă", "Locația nouă"],
    ["noua locație", "noua locație"],
    ["Intrarea Crinului nouă e locația", "[T1] e locația"],
    ["Ulița Verde nouă", "[T1]"],
    ["Drumul Morii nouă, joi", "[T1], joi"],
    ["Fundacul Teilor, nouă", "[T1], [T2]"],
    ["la nouă pe Drumul Morii", "la [T1] pe [T2]"],
    ["Dealul Viei unu", "[T1]"],
    ["Digul Vechi una", "[T1]"],
    ["Digul Vechi una e locația", "[T1] e locația"],
    ["Digul Vechi, una", "[T1], [T2]"],
    ["Intrarea Crinului un", "[T1]"],
    ["Locația e Intrarea Crinului una nouă", "Locația e [T1]"],
    ["Locația e strada Macilor, una nouă", "Locația e [T1], [T2]"],
    ["Locația e strada Macilor, o nouă", "Locația e [T1], o [T2]"],
    ["Locația e strada Macilor, interfon una nouă", "Locația e [T1]"],
    ["Mută la Delfinii o grupă nouă", "Mută la [T1] o grupă nouă"],
    ["ne mutăm pe digul vechi una", "ne mutăm pe [T1] vechi [T2]"],
    ["MUTĂ CURSUL PE DIGUL VECHI UNA", "MUTĂ CURSUL PE [T1] VECHI [T2]"],
    ["adaugă încă una", "adaugă încă una"],
    [
      "Redenumește cursul Delfinii un curs nou",
      "Redenumește cursul [T1] un curs nou",
    ],
    ["Creează cursul Maria prima iulie", "Creează cursul [T1] [T2]"],
    ["pe prima iulie", "pe [T1]"],
    ["o vreau pe a doua", "o vreau pe a doua"],
    ["pe Salcâmilor nr. 31", "pe [T1]. [T2]"],
    ["pe bulevardul Dacia nr. 12, bl. 4, sc. B, joi", "pe [T1], joi"],
    ["pe aleea Teilor treizeci și unu", "pe [T1]"],
    ["pe calea 13 Septembrie 90 bis", "pe [T1]"],
    ["Piața 1 Decembrie 1918 nr 7A", "[T1]"],
    ["PE ȘOSEAUA VIILOR 44", "PE [T1]"],
    ["Scrie [T2] la curs", "Scrie [T1] la curs"],
  ]
) {
  Deno.test("sent text: " + message, () => {
    const { text, restore } = outgoing(message);
    eq(text, expected);
    eq(restore(text), message);
  });
}

Deno.test("invented marks are refused", () => {
  throws(() => outgoing("Pune multe locuri").restore({ name: "[T1]" }));
  throws(() => outgoing("Curs Delfinii").restore({ a: ["[T2]"] }));
});

Deno.test("house number words are hidden next to any address", () => {
  for (
    const [message, sent] of [
      ["Curs pe strada Macilor - una", "Curs pe [T1]"],
      ["Curs pe strada Macilor (una)", "Curs pe [T1] ([T2])"],
      ["Curs pe strada Macilor: una", "Curs pe [T1]: [T2]"],
      ["Curs pe strada Macilor; una", "Curs pe [T1]; [T2]"],
      ["Curs pe strada Macilor / una", "Curs pe [T1] / [T2]"],
      ["Curs pe strada Macilor (o nouă)", "Curs pe [T1] (o [T2])"],
      ["Curs pe strada Macilor - una nouă", "Curs pe [T1]"],
      ["Una, strada Macilor, curs", "[T1], [T2], curs"],
      ["La un, pe strada Macilor", "La [T1], pe [T2]"],
      [
        "Un curs nou pe strada Macilor, o grupă nouă",
        "Un curs nou pe [T1], o grupă nouă",
      ],
    ]
  ) eq(outgoing(message).text, sent);
});

Deno.test("tagged numbers stay hidden and apart from names", () => {
  for (
    const [message, sent] of [
      ["inot luni la 17, 50 lei", "inot luni la [N1], [N2] lei"],
      ["la Bazinul Dacia 50 lei", "la [T1] [N2] lei"],
      ["la Sala Mare 18:30, joi", "la [T1] [N2]:[N3], joi"],
      ["la Sala 2, la cinci", "la [T1], la [N2]"],
      ["Cursul Delfinii 2, joi", "Cursul [T1], joi"],
      ["cursul pentru Maria 0722 123 456", "cursul pentru [T1]"],
    ]
  ) {
    const { text, restore } = outgoing(message, false, true);
    eq(text, sent);
    eq(restore(text), message);
    ok(!/\d/.test(text.replace(/\[[TN]\d+\]/g, "")));
  }
});
