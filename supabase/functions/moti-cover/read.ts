// Browser image requests have no bearer header. Always read as anon, never as service_role.
export async function readCover(
  req: Request,
  base: string,
  key: string,
  read = fetch,
) {
  const match = new URL(req.url).pathname.match(
    /\/moti-cover\/([a-f0-9-]{36}\/moti\/cover\.jpg)$/,
  );
  const headers = {
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Access-Control-Allow-Origin": "*",
  };
  const missing = () => new Response(null, { status: 404, headers });
  if (!match || req.method !== "GET") return missing();
  const res = await read(
    base +
      "/storage/v1/object/authenticated/moti-covers/" + match[1],
    {
      headers: { apikey: key, Authorization: "Bearer " + key },
      redirect: "error",
    },
  );
  const type = res.headers.get("content-type")?.split(";")[0] ?? "";
  if (!res.ok || !["image/jpeg", "image/png", "image/webp"].includes(type)) {
    await res.body?.cancel();
    return missing();
  }
  return new Response(res.body, {
    headers: { ...headers, "Content-Type": type },
  });
}
