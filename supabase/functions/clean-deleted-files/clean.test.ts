import { assertEquals } from "https://deno.land/std@0.177.0/testing/asserts.ts";
import { cleanDeletedFiles, type FileBatch } from "./clean.ts";

function storage(batches: FileBatch[], refused: (bucket: string) => boolean = () => false) {
  const calls: string[] = [];
  return {
    calls,
    next: () => Promise.resolve(batches.shift() ?? { folders: 0, files: [] }),
    remove(bucket: string, names: string[]) {
      calls.push(`${bucket}:${names.length}`);
      return refused(bucket) ? Promise.reject(new Error("REMOVE")) : Promise.resolve();
    },
  };
}
const folder = (bucket_id: string, count: number) => ({
  bucket_id,
  names: Array.from({ length: count }, (_, i) => `offer/${i}`),
});

Deno.test("removes every file in groups and goes on until no folder is due", async () => {
  const files = storage([
    { folders: 20, files: [folder("camp-photos", 250), folder("camp-rules", 1)] },
    { folders: 20, files: [] },
    { folders: 1, files: [folder("course-photos", 2)] },
  ]);
  assertEquals(await cleanDeletedFiles(files), { removed: 253, refused: 0, finished: true });
  assertEquals(files.calls, ["camp-photos:100", "camp-photos:100", "camp-photos:50", "camp-rules:1", "course-photos:2"]);
});

Deno.test("does nothing when no folder is due", async () => {
  const files = storage([]);
  assertEquals(await cleanDeletedFiles(files), { removed: 0, refused: 0, finished: true });
  assertEquals(files.calls, []);
});

Deno.test("refused files do not stop the folders after them", async () => {
  const files = storage([
    { folders: 1, files: [folder("camp-photos", 100)] },
    { folders: 1, files: [folder("course-photos", 3)] },
  ], (bucket) => bucket === "camp-photos");
  assertEquals(await cleanDeletedFiles(files), { removed: 3, refused: 100, finished: true });
});

Deno.test("stops at the time limit", async () => {
  const files = storage(Array.from({ length: 9 }, () => ({ folders: 1, files: [folder("camp-photos", 1)] })));
  let time = 0;
  assertEquals(await cleanDeletedFiles(files, () => (time += 20_000)), { removed: 2, refused: 0, finished: false });
});
