import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import type { CampPhotos } from "./camp-photos.ts";

const references = [
  ["camps", "hero_photo_storage_path"],
  ["camps", "gallery_json"],
  ["camp_photos", "storage_path"],
  ["camp_templates", "description"],
  ["camp_templates", "rules"],
] as const;

function read<T>(
  step: string,
  { data, error }: { data: T | null; error: unknown },
): T {
  if (error || data === null) throw new Error(step);
  return data;
}

export function campPhotosStore(db: SupabaseClient): CampPhotos {
  const bucket = db.storage.from("camp-photos");
  return {
    async campCount() {
      const { count, error } = await db.from("camps")
        .select("id", { count: "exact", head: true });
      return read("CAMP_COUNT", { data: count, error });
    },
    async existing(ids) {
      const rows = read(
        "CAMPS",
        await db.from("camps").select("id").in("id", ids),
      );
      return rows.map((row: { id: string }) => row.id);
    },
    async used(campId) {
      for (const [table, column] of references) {
        const rows = read(
          "REFERENCES",
          await db.from(table).select("id").like(column, `%${campId}%`)
            .limit(1),
        );
        if (rows.length) return true;
      }
      return false;
    },
    async list(path, offset, limit) {
      return read(
        "LIST",
        await bucket.list(path, {
          limit,
          offset,
          sortBy: { column: "name", order: "asc" },
        }),
      );
    },
    async remove(paths) {
      read("REMOVE", await bucket.remove(paths));
    },
  };
}
