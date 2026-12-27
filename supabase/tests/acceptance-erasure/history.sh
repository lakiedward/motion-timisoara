#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
is() { actual="$(sql -c "$1")"; test "$actual" = "$2" || { echo "Expected $2, got $actual: $1"; exit 1; }; }
new() { sql -c "insert into private.data_requests(kind, received_on) values ('$1', public.test_day(0)) returning number"; }
history() {
  sed "s/(0, 'PROFILE_ID', 'ACTIUNE', false)/($1, '$(sql -c 'select public.test_id(15)')', '$2', $3)/" /tmp/history.sql >/tmp/run.sql
  sql -f /tmp/run.sql 2>/tmp/refusal
}
refused() { if history "$2" "$3" "$4" >/dev/null; then echo "Accepted $3"; exit 1; fi; grep -q "$1" /tmp/refusal || { cat /tmp/refusal; exit 1; }; }
inbox='select string_agg(kind, chr(44) order by created_at, kind) from private.notification_inbox where recipient = public.test_id(15)'
announce() { sql -c "insert into public.course_announcements(course_id, author_user_id, content) values (public.test_id(31), public.test_id(20), 'Anunț $1')"; }
import() { sql -c 'select private.import_notifications()' >/dev/null; }

sql -c "set session_replication_role = replica; insert into public.enrollments(id, kind, entity_id, child_id, status)
  values (public.test_id(315), 'COURSE', public.test_id(31), public.test_id(215), 'ACTIVE')"
announce 1; import
is "$inbox" announcement
stop="$(new NOTIFICATION_OBJECTION)"; resume="$(new NOTIFICATION_RESUME)"
history "$stop" OPRESTE false | grep -q '"excluded": false, "notifications": 1\|"notifications": 1'
is "$inbox" announcement
refused 'nu este deschisă' "$resume" OPRESTE true
refused 'nu este pe lista' "$resume" REIA true
history "$stop" OPRESTE true | grep -q '"excluded": true'
is "$inbox" ''
refused 'nu este deschisă' "$stop" OPRESTE true
announce 2
refused 'nu este încă prelucrată' "$resume" REIA true
is "select count(*) from private.notification_objections" 1
import
is "$inbox" ''
history "$resume" REIA false | grep -q '"excluded": true'
history "$resume" REIA true | grep -q '"excluded": false'
import
is "$inbox" ''
announce 3; import
is "$inbox" announcement
is "select string_agg(outcome, ',') from private.data_requests where kind like 'NOTIFICATION%'" ADMITTED,ADMITTED
is "select count(*) from private.data_requests where kind like 'NOTIFICATION%' and acceptance_id is not null" 0
echo 'Stopping and resuming the notification history works on request, without older notifications'
