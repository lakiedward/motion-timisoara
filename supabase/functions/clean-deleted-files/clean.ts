export type StoredFile = { bucket_id: string; name: string };
export type DeletedFiles = {
  next(): Promise<StoredFile[]>;
  remove(bucket: string, names: string[]): Promise<void>;
};

const TIME_LIMIT_MS = 45_000;

export async function cleanDeletedFiles(files: DeletedFiles, now: () => number = Date.now) {
  const started = now();
  let removed = 0;
  let left = await files.next();
  while (left.length > 0 && now() - started < TIME_LIMIT_MS) {
    for (const [bucket, group] of Map.groupBy(left, (file) => file.bucket_id)) {
      try {
        await files.remove(bucket, group.map((file) => file.name));
      } catch {
        console.error(`clean-deleted-files: ${bucket} refused ${group.length} files`);
      }
    }
    const before = new Set(left.map((file) => `${file.bucket_id}/${file.name}`));
    const after = await files.next();
    const stuck = after.filter((file) => before.has(`${file.bucket_id}/${file.name}`)).length;
    removed += left.length - stuck;
    left = after;
    if (stuck > 0) return { removed, finished: false };
  }
  return { removed, finished: left.length === 0 };
}
