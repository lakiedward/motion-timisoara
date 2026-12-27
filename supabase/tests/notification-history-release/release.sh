#!/bin/sh
set -eu

database="$1"
run() { psql -X -q -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@" >/tmp/out 2>&1; }
must() { run "$@" || { cat /tmp/out; exit 1; }; }
refused() {
  text="$1"; shift
  if run "$@"; then echo "Expected refusal: $text"; exit 1; fi
  grep -q "$text" /tmp/out || { cat /tmp/out; exit 1; }
}
dump() {
  pg_dump -s -U supabase_admin -d "$database" -n public -n private | grep -v '^.restrict\|^.unrestrict' >"/tmp/$1.dump"
  psql -XAt -U supabase_admin -d "$database" -c 'select jobname, schedule, active, command from cron.job order by 1' >>"/tmp/$1.dump"
}

must -f /tmp/history.sql
dump original
refused 'Aplică întâi 00193' -f /tmp/package/package.sql
must --single-transaction -f /tmp/package/00193_notification_inbox.sql
dump before
refused 'Oprește întâi jobul' -f /tmp/package/package.sql
must -f /tmp/package/pause.sql
{
  echo "BEGIN;"
  echo "CREATE OR REPLACE FUNCTION private.require_push_parent() RETURNS UUID LANGUAGE sql AS 'SELECT NULL::UUID';"
  sed '1d' /tmp/package/package.sql
} >/tmp/changed.sql
refused 'diferă de cea verificată' -f /tmp/changed.sql
must -f /tmp/package/package.sql
test "$(psql -XAt -U supabase_admin -d "$database" -c "select string_agg(name, ',' order by version) from supabase_migrations.schema_migrations")" = \
  notification_events,notification_web,notification_objection,web_push_gate,service_history_only,notification_lock_order
test "$(psql -XAt -U supabase_admin -d "$database" -c "select count(*) from supabase_migrations.schema_migrations where version >= to_char(now() at time zone 'UTC', 'YYYYMMDDHH24MISS')")" = 0
refused 'există deja' -f /tmp/package/package.sql
must -f /tmp/package/resume.sql
dump package
refused 'Oprește întâi jobul' -f /tmp/package/rollback-00194-00198.sql
must -f /tmp/package/pause.sql
psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" -f /tmp/lease.sql
refused 'în curs de trimitere' -f /tmp/package/rollback-00194-00198.sql
must -c 'DELETE FROM private.push_events'
must -f /tmp/package/rollback-00194-00198.sql
must -f /tmp/package/resume.sql
dump after
diff /tmp/before.dump /tmp/after.dump
for number in 00194 00195 00196 00197 00198 00223; do must -f /tmp/migrations/${number}_*.sql; done
dump migrations
diff /tmp/migrations.dump /tmp/package.dump
must --single-transaction -f /tmp/package/00199_mcp_inbox_access.sql
must --single-transaction -f /tmp/package/rollback-00199.sql
must --single-transaction -f /tmp/package/00199_mcp_inbox_access.sql
must -f /tmp/package/pause.sql
refused 'Anulează întâi 00199' -f /tmp/package/rollback-00194-00198.sql
must -f /tmp/package/resume.sql
must -f /tmp/package/rollback-00199.sql
dump without199
grep -q "client_id" /tmp/without199.dump
sed -i "/AND NOT coalesce(auth.jwt() ? 'client_id', false)/d" /tmp/without199.dump
diff /tmp/migrations.dump /tmp/without199.dump
refused 'Anulează întâi 00194' -f /tmp/package/rollback-00193.sql
must -f /tmp/package/pause.sql
must -f /tmp/package/rollback-00194-00198.sql
must -f /tmp/package/rollback-00193.sql
must -f /tmp/package/resume.sql
dump end
diff /tmp/original.dump /tmp/end.dump

must --single-transaction -f /tmp/package/00193_notification_inbox.sql
must -f /tmp/package/pause.sql
must -f /tmp/package/package.sql
must --single-transaction -f /tmp/package/00199_mcp_inbox_access.sql
must -f /tmp/package/resume.sql
for number in 00200 00203; do must -f /tmp/migrations/${number}_*.sql; done
must -f /tmp/locks.sql
sh /tmp/locks.sh "$database"
echo 'The notification history package matches its migrations and rolls back completely'
