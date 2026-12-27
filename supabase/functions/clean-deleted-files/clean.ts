export type FileBatch = { folders: number; files: { bucket_id: string; names: string[] }[] };
export type DeletedFiles = {
  next(): Promise<FileBatch>;
  remove(bucket: string, names: string[]): Promise<void>;
};

const TIME_LIMIT_MS = 45_000;
const CHUNK = 100;

export async function cleanDeletedFiles(files: DeletedFiles, now: () => number = Date.now) {
  const started = now();
  const summary = { removed: 0, refused: 0, finished: false };
  while (now() - started < TIME_LIMIT_MS) {
    const batch = await files.next();
    if (batch.folders === 0) return { ...summary, finished: true };
    for (const { bucket_id: bucket, names } of batch.files) {
      for (let start = 0; start < names.length; start += CHUNK) {
        const group = names.slice(start, start + CHUNK);
        try {
          await files.remove(bucket, group);
          summary.removed += group.length;
        } catch {
          summary.refused += group.length;
        }
      }
    }
  }
  return summary;
}
