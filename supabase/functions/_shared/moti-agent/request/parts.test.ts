import { deepStrictEqual as eq, ok } from "node:assert/strict";
import { prepareOffer } from "../../../moti-offer/proposal.ts";

const silent = () =>
  Promise.resolve({
    status: "unclear",
    kind: null,
    name: null,
    location: null,
    day: null,
  });
const read = async (message: string, draft?: { kind: "course" }) => {
  const answer = await prepareOffer(message, "COACH", draft, silent);
  return "draft" in answer ? answer.draft : undefined;
};

Deno.test("titles are cut where the next detail starts", async () => {
  for (
    const [message, name] of [
      ["Tabăra Aventura la Sinaia, 5 zile", "Aventura"],
      ["Curs numit Șoimii și descriere: Învățăm jocul.", "Șoimii"],
      ["Cursul Micii Campioni de marți la Sala Nova", "Micii Campioni"],
      ["Activitate nouă: Alergăm în parc, vineri", "Alergăm în parc"],
      ["Activitate numită Alergarea de duminică", "Alergarea de duminică"],
      [
        "tabara numita Exploratorii la Muntele Mic pentru copii intre 7 si 11 ani",
        "Exploratorii",
      ],
    ]
  ) eq((await read(message))?.name, name, message);
});

Deno.test("type, sport, audience and towns are not titles", async () => {
  for (
    const message of [
      "Curs de volei, luni",
      "Curs Înot, luni",
      "Grupa mare de înot, joi",
      "Grupa Avansați, miercuri",
      "Tabără de vară",
      "Tabără Sinaia 5-10 august",
      "Antrenament deschis, sâmbătă",
    ]
  ) eq((await read(message))?.name, undefined, message);
});

Deno.test("a place after the title is not part of it", async () => {
  for (
    const message of [
      "Tabără numită Pirații la Sadova, 5 zile",
      "Tabără numită Pirații la Sadova pentru copii",
    ]
  ) {
    eq(
      await read(message),
      { kind: "camp", name: "Pirații", location: "Sadova" },
      message,
    );
  }
});

Deno.test("places are taken only when there is one", async () => {
  for (
    const [message, location] of [
      ["Curs luni, Bazinul Delta", "Bazinul Delta"],
      ["Curs marți 10:00 Bazinul Delta 70 lei", "Bazinul Delta"],
      ["Curs joi la bazinul de la Colegiul Nou", "bazinul de la Colegiul Nou"],
      ["Curs joi, nu la Dacia, la Sala Mare", "Sala Mare"],
      ["Curs joi la Sala Nova sau la Sala Titan", undefined],
      ["Curs joi la Sala Nova și la Sala Titan", undefined],
      ["Tabără la Straja, plecare din Timișoara", "Straja"],
      ["Curs joi, Baza Sportivă Nr. 2", undefined],
      ["Tabără la Baza Albatros, cazare la Hotel Nord", "Baza Albatros"],
    ]
  ) eq((await read(String(message)))?.location, location, message);
});

Deno.test("a race is an activity, not a course", async () => {
  eq(await read("Fac o cursă sâmbătă"), { kind: "activity", weekday: 6 });
  eq(await read("Fac un curs sâmbătă"), { kind: "course", weekday: 6 });
  ok((await read("Cursul Delfinii, sâmbătă"))?.kind === "course");
});

Deno.test("a short correction fills one field", async () => {
  const draft = { kind: "course" } as const;
  eq(await read("Bazinul Opal", draft), { ...draft, location: "Bazinul Opal" });
  eq(await read("schimbă numele în Rechinii", draft), {
    ...draft,
    name: "Rechinii",
  });
  eq(await read("zi-i Șoimii", draft), { ...draft, name: "Șoimii" });
  eq(await read("de luni pe joi", draft), { ...draft, weekday: 4 });
});

Deno.test("a title is whole or stays empty", async () => {
  for (
    const [message, name] of [
      [
        "Curs „Înot pentru începători”, lunea, la Bazin Olimpic",
        "Înot pentru începători",
      ],
      ["Curs numit Înot pentru începători, luni", "Înot pentru începători"],
      [
        "Activitate cu numele Alergare pentru adulți, joi",
        "Alergare pentru adulți",
      ],
      ["Curs Cros în pădure, joi, la Sala Nova", "Cros în pădure"],
      ["Cursul Patinaj de seară, joi", "Patinaj de seară"],
      ["Cursul se numește Dans și joacă și e la Sala Nova", "Dans și joacă"],
      ["Curs Acrobații Sala Nova joi 18:00", "Acrobații"],
      ["Curs numit Baschet 3 la 3, joi", undefined],
      ["Curs numit Mișcare fără griji, joi", undefined],
      ["Curs Delfinii nivel 2, joi", undefined],
      ["Nume: de ales. Curs joi", undefined],
      ["Cursul meu Delfinii joi", undefined],
    ]
  ) eq((await read(String(message)))?.name, name, message);
});

Deno.test("a title keeps its own la, in or pe", async () => {
  for (
    const title of [
      "Fotbal pe Iarbă",
      "Dansăm la Soare",
      "Pești în Larg",
      "Aventuri pe Roți",
    ]
  ) {
    eq(await read(`Curs numit ${title}, marți la 17`), {
      kind: "course",
      weekday: 2,
    });
    eq(await read(`Curs numit ${title}, marți la 17, la Sala Olimpia`), {
      kind: "course",
      name: title,
      location: "Sala Olimpia",
      weekday: 2,
    });
  }
  eq(await read("Curs numit Delfinii la Sala Olimpia, marți"), {
    kind: "course",
    name: "Delfinii",
    location: "Sala Olimpia",
    weekday: 2,
  });
  eq(
    (await read("Curs numit Schi pe Valea Albă, marți"))?.name,
    undefined,
  );
});

Deno.test("labelled details after a description stay separate", async () => {
  eq(
    await read(
      "Curs „Înot pentru începători”. Descriere: Lecții în apă mică. Locul: Bazin Olimpic. Ziua: luni",
    ),
    {
      kind: "course",
      name: "Înot pentru începători",
      description: "Lecții în apă mică",
      location: "Bazin Olimpic",
      weekday: 1,
    },
  );
});

Deno.test("an unclear place stays empty", async () => {
  for (
    const message of [
      "Curs joi la Sala Nova 18",
      "Curs joi, locația o aleg eu",
      "Locația: de stabilit. Curs joi",
      "Curs de înot la bazin, joi",
      "Curs la Școala Nr 5 Giroc, joi",
    ]
  ) eq((await read(message))?.location, undefined, message);
});
