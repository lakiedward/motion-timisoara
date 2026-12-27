export type Entry = { id: string | null; name: string };
export type CampPhotos = {
  campCount: () => Promise<number>;
  existing: (ids: string[]) => Promise<string[]>;
  used: (campId: string) => Promise<boolean>;
  list: (path: string, offset: number, limit: number) => Promise<Entry[]>;
  remove: (paths: string[]) => Promise<void>;
};

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const subfolders = ["hero", "gallery"];
const PAGE = 1000;
const BATCH = 100;

function chunks<T>(items: T[]): T[][] {
  return Array.from(
    { length: Math.ceil(items.length / BATCH) },
    (_, i) => items.slice(i * BATCH, (i + 1) * BATCH),
  );
}

async function all(port: CampPhotos, path: string): Promise<Entry[]> {
  const entries: Entry[] = [];
  for (;;) {
    const page = await port.list(path, entries.length, PAGE);
    if (!page.length) return entries;
    entries.push(...page);
  }
}

export async function purgeDeletedCampPhotos(
  port: CampPhotos,
): Promise<{ deleted: number; stopped: boolean }> {
  let deleted = 0;
  try {
    const folders = (await all(port, ""))
      .filter((entry) => entry.id === null && uuid.test(entry.name))
      .map((entry) => entry.name);
    if (!folders.length) return { deleted, stopped: false };
    if (!(await port.campCount() > 0)) throw new Error("NO_CAMPS");

    const missing: string[] = [];
    for (const ids of chunks(folders)) {
      const found = new Set(await port.existing(ids));
      missing.push(...ids.filter((id) => !found.has(id)));
    }

    const orphans: { campId: string; paths: string[] }[] = [];
    for (const campId of missing) {
      if (await port.used(campId)) continue;
      const paths: string[] = [];
      for (const subfolder of subfolders) {
        const path = `${campId}/${subfolder}`;
        for (const file of await all(port, path)) {
          if (file.id !== null) paths.push(`${path}/${file.name}`);
        }
      }
      if (paths.length) orphans.push({ campId, paths });
    }

    for (const { campId, paths } of orphans) {
      for (const batch of chunks(paths)) {
        if (
          (await port.existing([campId])).length || await port.used(campId)
        ) break;
        await port.remove(batch);
        deleted += batch.length;
      }
    }
    return { deleted, stopped: false };
  } catch (error) {
    console.error(
      "Curățarea pozelor de tabără s-a oprit:",
      error instanceof Error ? error.message : "UNKNOWN",
    );
    return { deleted, stopped: true };
  }
}
