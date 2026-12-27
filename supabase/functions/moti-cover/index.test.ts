import { readCover } from "./read.ts";
Deno.test("read only the published cover as anon, never forward credentials", async () => {
  const path = "bd5a0112-c0be-4b94-8c8c-071dddf4e6f6/moti/cover.jpg";
  const base = "https://local.invalid";
  const request = (suffix: string) =>
    new Request(base + "/functions/v1/moti-cover/" + suffix, {
      headers: { Authorization: "Bearer caller" },
    });
  const denied = () => {
    throw Error("unexpected fetch");
  };
  if ((await readCover(request("foo"), base, "anon", denied)).status !== 404) {
    throw Error("path");
  }
  const legacy = path.replace(
    "cover.jpg",
    "01a2984d-b913-7583-bb2a-14c17be42cd3.jpg",
  );
  if ((await readCover(request(legacy), base, "anon", denied)).status !== 404) {
    throw Error("legacy");
  }
  for (
    const [status, type, expected] of [[400, "application/json", 404], [
      200,
      "text/html",
      404,
    ], [200, "image/png", 200]] as const
  ) {
    const result = await readCover(
      request(path + "?token=caller"),
      base,
      "anon",
      async (url, opts) => {
        if (
          url !==
            base + "/storage/v1/object/authenticated/moti-covers/" + path ||
          new Headers(opts?.headers).get("Authorization") !== "Bearer anon"
        ) throw Error("identity");
        return new Response("bytes", {
          status,
          headers: { "Content-Type": type },
        });
      },
    );
    if (
      result.status !== expected ||
      !result.headers.get("cache-control")?.includes("no-store") ||
      await result.text() !== (expected === 200 ? "bytes" : "")
    ) throw Error("response");
  }
});
