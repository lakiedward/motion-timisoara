#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
sql <<'SQL'
CREATE FUNCTION public.test_slow() RETURNS TRIGGER LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(1.5); RETURN OLD; END $$;
CREATE TRIGGER zz_test_slow BEFORE DELETE ON public.courses FOR EACH ROW EXECUTE FUNCTION public.test_slow();
CREATE FUNCTION public.test_mark(occurrence UUID) RETURNS TEXT LANGUAGE sql AS $$
    SELECT public.record_attendance_transaction(public.test_id(1), jsonb_build_object('requestId', gen_random_uuid(),
        'occurrenceId', occurrence, 'childId', public.test_id(203), 'status', 'PRESENT')) ->> 'code'
$$;
INSERT INTO public.course_occurrences(id, course_id, starts_at, ends_at)
SELECT public.test_id(600 + i), public.test_id(1001), now(), now() + INTERVAL '1 hour' FROM generate_series(1, 2) i;
INSERT INTO public.coach_entrance_codes(coach_id, token) VALUES (public.test_id(1), repeat('a', 32))
    ON CONFLICT (coach_id) DO UPDATE SET token = excluded.token;
SQL
sql -c "DELETE FROM public.courses WHERE id = public.test_id(1001)" &
deletion=$!
attempt=0
until [ "$(sql -c "select count(*) from pg_stat_activity where wait_event='PgSleep'")" = 1 ]; do
  attempt=$((attempt + 1))
  test "$attempt" -lt 100
  sleep 0.05
done
sql -c "select set_config('request.jwt.claim.sub', public.test_id(3)::text, false); select public.entrance_checkin(repeat('a', 32), public.test_id(602), public.test_id(203), gen_random_uuid()) ->> 'code'" >/tmp/entrance &
entrance=$!
test "$(sql -c 'select public.test_mark(public.test_id(601))')" = OCCURRENCE_NOT_FOUND
wait "$entrance"
grep -qx OCCURRENCE_NOT_FOUND /tmp/entrance
wait "$deletion"
test "$(sql -c 'select count(*) from public.courses where id = public.test_id(1001)')" = 0
test "$(sql -c 'select count(*) from public.next_files_to_clean(1000)')" = 4
echo 'Files of deleted offers are removed, files in use stay'
