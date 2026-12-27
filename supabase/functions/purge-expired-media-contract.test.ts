import { isServiceCaller } from "./purge-expired-media/auth.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { purgeDeletedCampPhotos } from "./purge-expired-media/camp-photos.ts";
import { campPhotosStore } from "./purge-expired-media/camp-photos-store.ts";

function assertEquals(actual: unknown, expected: unknown, label: string) {
  if (actual !== expected) throw new Error(`${label}: expected ${expected}, got ${actual}`);
}

function jwt(claims: Record<string, unknown>): string {
  const encode = (value: unknown) =>
    btoa(JSON.stringify(value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode(claims)}.signature`;
}

Deno.test("accepts the configured service key", () => {
  assertEquals(isServiceCaller("Bearer sb_secret_abc", "sb_secret_abc"), true, "exact key");
});

Deno.test("accepts a service_role JWT the gateway already verified", () => {
  assertEquals(
    isServiceCaller(`Bearer ${jwt({ role: "service_role" })}`, "sb_secret_other"),
    true,
    "legacy service_role JWT",
  );
});

Deno.test("refuses anon and user tokens", () => {
  assertEquals(isServiceCaller(`Bearer ${jwt({ role: "anon" })}`, "key"), false, "anon");
  assertEquals(isServiceCaller(`Bearer ${jwt({ role: "authenticated" })}`, "key"), false, "user");
});

Deno.test("refuses missing, malformed and empty credentials", () => {
  assertEquals(isServiceCaller(null, "key"), false, "missing");
  assertEquals(isServiceCaller("Basic abc", "key"), false, "scheme");
  assertEquals(isServiceCaller("Bearer ", "key"), false, "empty");
  assertEquals(isServiceCaller("Bearer not-a-jwt", "key"), false, "garbage");
  assertEquals(isServiceCaller("Bearer a.%%%.c", undefined), false, "bad payload");
});

const ids = (count: number, from = 0) =>
  Array.from(
    { length: count },
    (_, i) => `00000000-0000-4000-8000-${String(from + i).padStart(12, "0")}`,
  );
type Options = {
  camps: string[];
  files: string[];
  references?: Record<string, string>;
  fail?: (request: string, seen: number) => boolean;
  create?: (request: string, camps: Set<string>) => void;
};

async function cleanup(options: Options) {
  const camps = new Set(options.camps), files = new Set(options.files);
  const removed: string[] = [], requests: string[] = [];
  const db = createClient("http://storage.test", "key", {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const request = new Request(input, init), url = new URL(request.url);
        const body = request.method === "GET" || request.method === "HEAD"
          ? null
          : await request.json();
        const key = `${request.method} ${url.pathname.split("/").slice(3).join("/")}${decodeURIComponent(url.search)}`;
        if (options.fail?.(key, requests.length)) {
          return Response.json({ message: "down" }, { status: 500 });
        }
        requests.push(key);
        options.create?.(key, camps);
        if (request.method === "HEAD") {
          return new Response(null, {
            headers: { "content-range": `*/${camps.size}` },
          });
        }
        if (request.method === "DELETE") {
          for (const path of body.prefixes) {
            files.delete(path);
            removed.push(path);
          }
          return Response.json(body.prefixes.map((name: string) => ({ name })));
        }
        if (request.method === "POST") {
          const prefix = body.prefix ? body.prefix + "/" : "";
          const entries = new Map<string, string | null>();
          for (const path of files) {
            if (!path.startsWith(prefix)) continue;
            const [name, ...rest] = path.slice(prefix.length).split("/");
            entries.set(name, rest.length ? null : path);
          }
          return Response.json(
            [...entries].sort(([a], [b]) => a < b ? -1 : 1)
              .slice(body.offset, body.offset + body.limit)
              .map(([name, id]) => ({ name, id })),
          );
        }
        const search = decodeURIComponent(url.search);
        if (/[?&]id=in\./.test(search)) {
          return Response.json(
            [...camps].filter((id) => search.includes(id)).slice(0, 1000)
              .map((id) => ({ id })),
          );
        }
        const table = url.pathname.split("/").at(-1)!;
        const value = options.references?.[table];
        return Response.json(
          value && search.includes(value) ? [{ id: value }] : [],
        );
      },
    },
  });
  const silent = console.error;
  console.error = () => {};
  try {
    const result = await purgeDeletedCampPhotos(campPhotosStore(db));
    return { ...result, removed, files, requests };
  } finally {
    console.error = silent;
  }
}
const photo = (id: string, folder = "hero") => `${id}/${folder}/a.jpg`;

Deno.test("removes only the photos of a deleted camp", async () => {
  const [kept, gone] = ids(2);
  const r = await cleanup({
    camps: [kept],
    files: [photo(kept), photo(gone), photo(gone, "gallery"), "stray.jpg", "notes/hero/a.jpg"],
  });
  assertEquals(r.stopped, false, "finished");
  assertEquals(r.removed.sort().join(), [photo(gone, "gallery"), photo(gone)].join(), "removed");
  assertEquals(r.files.size, 3, "kept files");
});

Deno.test("any failed read or listing stops before the first deletion", async () => {
  const [kept, gone, other] = ids(3);
  const base = {
    camps: [kept],
    files: [photo(kept), photo(gone), photo(other, "gallery")],
  };
  const clean = await cleanup(base);
  const first = clean.requests.findIndex((r) => r.startsWith("DELETE"));
  assertEquals(first > 10, true, "reads come first");
  for (let step = 0; step < first; step++) {
    const r = await cleanup({ ...base, fail: (_, seen) => seen === step });
    assertEquals(r.stopped, true, `stopped at ${clean.requests[step]}`);
    assertEquals(r.removed.length, 0, `nothing removed at ${clean.requests[step]}`);
  }
});

Deno.test("an empty camp list never empties the bucket", async () => {
  const r = await cleanup({ camps: [], files: ids(3).map((id) => photo(id)) });
  assertEquals(r.stopped, true, "stopped");
  assertEquals(r.removed.length, 0, "removed");
  const empty = await cleanup({ camps: ids(1), files: [] });
  assertEquals(empty.stopped, false, "empty bucket");
});

Deno.test("more than 1000 camps and photos are read in full", async () => {
  const camps = ids(2350), [gone] = ids(1, 9000);
  const gallery = Array.from({ length: 1205 }, (_, i) => `${gone}/gallery/${i}.jpg`);
  const r = await cleanup({ camps, files: [...camps.map((id) => photo(id)), ...gallery] });
  assertEquals(r.stopped, false, "finished");
  assertEquals(r.deleted, 1205, "orphan gallery");
  assertEquals(r.files.size, 2350, "existing camps keep their photos");
});

Deno.test("photos used by another camp or a template stay", async () => {
  const [kept, gone] = ids(2);
  for (const table of ["camps", "camp_photos", "camp_templates"]) {
    const r = await cleanup({
      camps: [kept],
      files: [photo(gone)],
      references: { [table]: gone },
    });
    assertEquals(r.removed.length, 0, table);
    assertEquals(r.stopped, false, table);
  }
});

Deno.test("a camp found right before the deletion keeps its photos", async () => {
  const [kept, late] = ids(2);
  let checks = 0;
  const r = await cleanup({
    camps: [kept],
    files: [photo(late)],
    create: (request, camps) => {
      if (request.includes("id=in.") && ++checks === 2) camps.add(late);
    },
  });
  assertEquals(checks, 2, "second confirmation");
  assertEquals(r.removed.length, 0, "removed");
});
