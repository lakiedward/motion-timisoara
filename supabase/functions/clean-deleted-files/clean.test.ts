import { assertEquals } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import { cleanDeletedFiles, type StoredFile } from "./clean.ts";

function storage(count: number, refused: (file: string) => boolean = () => false) {
  let stored: StoredFile[] = Array.from({ length: count }, (_, i) => ({
    bucket_id: i % 2 ? "camp-rules" : "camp-photos",
    name: `camp/${i}`,
  }));
  const calls: string[] = [];
  return {
    calls,
    left: () => stored.length,
    next: () => Promise.resolve(stored.slice(0, 100)),
    remove(bucket: string, names: string[]) {
      calls.push(`${bucket}:${names.length}`);
      if (refused(bucket)) return Promise.reject(new Error("REMOVE"));
      stored = stored.filter((file) => file.bucket_id !== bucket || !names.includes(file.name));
      return Promise.resolve();
    },
  };
}

Deno.test("removes every file, bucket by bucket", async () => {
  const files = storage(250);
  assertEquals(await cleanDeletedFiles(files), { removed: 250, finished: true });
  assertEquals(files.left(), 0);
  assertEquals(files.calls, [
    "camp-photos:50", "camp-rules:50", "camp-photos:50", "camp-rules:50", "camp-photos:25", "camp-rules:25",
  ]);
});

Deno.test("does nothing when no file is left", async () => {
  const files = storage(0);
  assertEquals(await cleanDeletedFiles(files), { removed: 0, finished: true });
  assertEquals(files.calls, []);
});

Deno.test("a refused bucket does not stop the other one and the next run resumes", async () => {
  let down = true;
  const files = storage(10, (bucket) => down && bucket === "camp-photos");
  assertEquals(await cleanDeletedFiles(files), { removed: 5, finished: false });
  assertEquals(files.left(), 5);
  down = false;
  assertEquals(await cleanDeletedFiles(files), { removed: 5, finished: true });
});

Deno.test("stops at the time limit and reports the work as unfinished", async () => {
  const files = storage(250);
  let time = 0;
  assertEquals(await cleanDeletedFiles(files, () => (time += 30_000)), { removed: 100, finished: false });
  assertEquals(files.left(), 150);
});
