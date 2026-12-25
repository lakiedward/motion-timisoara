#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
sql <<'SQL'
UPDATE private.file_cleanup SET next_at = now() + INTERVAL '1 hour';
SET session_replication_role = replica;
INSERT INTO storage.objects(bucket_id, name)
SELECT 'course-photos', public.test_id(5000 + i % 300) || '/gallery/' || public.test_id(i) || '.jpg' FROM generate_series(1, 3000) i;
INSERT INTO private.file_cleanup(bucket_id, prefix)
SELECT 'course-photos', public.test_id(5000 + i) || '/' FROM generate_series(0, 299) i;
SQL
for run in 1 2 3; do
  sql -c "begin; select file ->> 'bucket_id' || '/' || name from jsonb_array_elements(public.next_files_to_clean(100) -> 'files') file,
    jsonb_array_elements_text(file -> 'names') name; select pg_sleep(1); commit" | grep . >"/tmp/files$run" &
done
wait
test "$(cat /tmp/files1 /tmp/files2 /tmp/files3 | wc -l)" = 3000
test "$(cat /tmp/files1 /tmp/files2 /tmp/files3 | sort -u | wc -l)" = 3000
test "$(sql -c "select public.next_files_to_clean(100) ->> 'folders'")" = 0
sql <<'SQL'
DO $$
DECLARE started TIMESTAMPTZ := clock_timestamp();
BEGIN
    INSERT INTO private.file_cleanup(bucket_id, prefix)
        SELECT 'camp-photos', public.test_id(9000 + i) || '/' FROM generate_series(1, 5000) i;
    DELETE FROM public.courses WHERE id = public.test_id(1001);
    SET CONSTRAINTS ALL IMMEDIATE;
    ASSERT clock_timestamp() - started < INTERVAL '2 seconds', 'Deleting an offer slows down with the queue';
END $$;
SQL
echo 'Files of deleted offers are removed, files in use stay'
