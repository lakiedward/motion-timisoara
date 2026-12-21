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
      ["Activitate nouă: „Alergăm în parc”, vineri", "Alergăm în parc"],
      ["Activitate numită „Alergarea de duminică”", "Alergarea de duminică"],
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
      ["Curs numit Înot pentru începători, luni", undefined],
      [
        "Activitate cu numele Alergare pentru adulți, joi",
        undefined,
      ],
      ["Curs Cros în pădure, joi, la Sala Nova", undefined],
      ["Curs „Cros în pădure”, joi, la Sala Nova", "Cros în pădure"],
      ["Cursul Patinaj de seară, joi", undefined],
      ["Cursul se numește Dans și joacă și e la Sala Nova", undefined],
      ["Cursul se numește Dans și joacă, e la Sala Nova", undefined],
      ["Curs numit Foci Juniori joi", "Foci Juniori"],
      ["Curs numit Delfinii mici, joi", undefined],
      ["Curs numit „Delfinii mici” joi", "Delfinii mici"],
      ["Curs numit Delfinii mici joi", undefined],
      ["curs numit foci joi", "foci"],
      ["curs numit delfinii mici, joi", undefined],
      ["curs numit „delfinii mici”, joi", "delfinii mici"],
      ["Vreau un curs numit Foci facem sport, joi", undefined],
      [
        "Vreau un curs numit Foci cu multe jocuri, joi la Sala Olimpia",
        undefined,
      ],
      ["Vreau un curs numit Foci și atât.", undefined],
      ["Vreau un curs numit Foci nou, joi", undefined],
      ["Vreau un curs numit Foci, joi", "Foci"],
      ["Vreau un curs numit Foci Juniori, joi", "Foci Juniori"],
      ["curs numit delfinii mici joi", undefined],
      ["Curs Numit Foci Ne Vedem Joi", undefined],
      ["CURS NUMIT FOCI NE VEDEM JOI", undefined],
      ["Curs Acrobații Sala Nova joi 18:00", "Acrobații"],
      ["Curs numit Baschet 3 la 3, joi", undefined],
      ["Curs numit Mișcare fără griji, joi", undefined],
      ["Curs Delfinii nivel 2, joi", undefined],
      ["Nume: de ales. Curs joi", undefined],
      ["Cursul meu Delfinii joi", undefined],
    ]
  ) eq((await read(String(message)))?.name, name, message);
});

Deno.test("words after an unquoted title never fill it", async () => {
  for (
    const rest of [
      "ne vedem joi la Sala Olimpia",
      "ținem joi",
      "fiecare joi",
      "la ora cinci",
      "cu începere de joi",
      "ne antrenăm joi",
      "antrenează Maria joi",
      "jucăm afară joi",
    ]
  ) {
    for (
      const start of ["Vreau un curs numit", "Cursul", "Numele e", "Titlu:"]
    ) {
      for (const title of ["Foci", "Foci Juniori"]) {
        const message = `${start} ${title} ${rest}`;
        for (
          const [text, whole] of [
            [message, title],
            [message.toLowerCase(), title.toLowerCase()],
            [message.toUpperCase(), title.toUpperCase()],
          ]
        ) {
          const name = (await read(text, { kind: "course" }))?.name;
          ok(name === undefined || name === whole, `${text}: ${name}`);
        }
      }
    }
  }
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

Deno.test("loose words after a title never become part of it", async () => {
  for (
    const title of [
      "Foci",
      "Tigrii și Leii",
      "Dansăm la Soare",
      "Cros în pădure",
    ]
  ) {
    for (
      const rest of [
        "de joi",
        "de mâine",
        "din ianuarie",
        "la 50 lei",
        "la prețul de 50 lei",
        "la ora 17 joi",
        "pentru 10 copii",
        "pentru fete",
        "ținut la Sala Olimpia",
        "și ziua joi",
        "doar joi",
        "și restul cum era",
        "în loc de Pinguinii",
        "de înot",
        "lunar",
        "ok",
        "toată vara",
        "cât mai repede",
        "în aer liber",
        "la piscina Delta joi",
        "grupa mică",
        "plata cash",
        "antrenor principal",
        "perioada 5-10 iulie",
      ]
    ) {
      for (const start of ["Curs numit", "Cursul", "Curs. Titlu:"]) {
        const message = `${start} ${title} ${rest}`;
        const name = (await read(message))?.name;
        ok(name === undefined || name === title, `${message}: ${name}`);
      }
    }
  }
  eq((await read("Curs numit Tigrii și Leii, joi"))?.name, "Tigrii și Leii");
});

Deno.test("a day comes only from the schedule", async () => {
  for (
    const [message, weekday] of [
      ["Curs numit Foci. Descriere: ne vedem joi la joacă", undefined],
      ["Curs numit Foci. Înscrieri până vineri", undefined],
      ["Curs numit Foci, timp de 3 luni", undefined],
      ["Curs numit Foci, sâmbăta și duminica", undefined],
      ["Curs numit Foci, de luni până vineri", undefined],
      ["Curs numit Foci, luni-vineri", undefined],
      ["Curs numit Foci, joi. Înscrieri până vineri", 4],
    ]
  ) eq((await read(String(message)))?.weekday, weekday, String(message));
});

const talk = (message: string, kind: "course" | "camp" = "course") =>
  prepareOffer(
    message,
    "COACH",
    { kind, name: "Foci", location: "Sala Olimpia", weekday: 4 },
    null,
  );

Deno.test("a new offer does not inherit the previous one", async () => {
  for (
    const [message, kind, name] of [
      ["Vreau o tabără numită Pirații", "camp", "Pirații"],
      ["Încă un curs numit Delfinii", "course", "Delfinii"],
      ["Curs numit Delfinii", "course", "Delfinii"],
    ]
  ) {
    const answer = await talk(message);
    eq("draft" in answer ? answer.draft : null, { kind, name }, message);
  }
  eq((await talk("altă ofertă")).status, "cancelled");
});

Deno.test("a correction keeps the rest of the draft", async () => {
  const kept = { name: "Foci", location: "Sala Olimpia" };
  for (
    const [message, draft] of [
      ["nu mai vreau joi, vreau marți", {
        kind: "course",
        ...kept,
        weekday: 2,
      }],
      ["e tabără, nu curs", { kind: "camp", ...kept, weekday: 4 }],
      ["schimbă cursul în tabără", { kind: "camp", ...kept, weekday: 4 }],
    ] as const
  ) {
    const answer = await talk(message);
    eq(answer.status, "proposal", message);
    eq("draft" in answer ? answer.draft : null, draft, message);
  }
});

Deno.test("a place near the offer is not its place", async () => {
  for (
    const message of [
      "Curs numit Foci, lângă Sala Dacia",
      "Curs numit Foci, vizavi de Sala Dacia",
      "Curs numit Foci, la sala de festivități",
    ]
  ) eq((await read(message))?.location, undefined, message);
});
