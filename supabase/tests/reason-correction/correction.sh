#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
run() { psql -XAtq -v ON_ERROR_STOP=1 -U postgres -d "$database" -f "$1" 2>/tmp/refusal; }
check() { run /tmp/check.sql; }
correct() {
  sed "s/'SURSA', 'ID_RAND', 'CAMP_TEXT', 'TEXT_ACTUAL', 'TEXT_CORECTAT', false/'$1', '$2', '$3', '$4', '$5', $6/" /tmp/correct.sql >/tmp/run.sql
  run /tmp/run.sql
}
refused() {
  if correct "$@" >/dev/null; then echo "Corrected $*"; exit 1; fi
  grep -q 'Nu s-a schimbat nimic' /tmp/refusal || { cat /tmp/refusal; exit 1; }
}

sql <<'Q'
set session_replication_role = replica;
update public.children set name = 'Ștefan-Bo Pop' where parent_id = public.test_id(1);
update public.children set name = 'Copil șters' where parent_id = public.test_id(2);
update public.profiles set name = 'Ioana Pop', deleted_at = case when id = public.test_id(3) then now() end
  where id in (public.test_id(1), public.test_id(2), public.test_id(3));
insert into public.payment_refunds(id, payment_id, method, amount, reason, status, origin)
select public.test_id(700 + i), public.test_id(400 + person), 'CARD', 100, reason, 'succeeded', 'ADMIN'
from (values (7, 1, 'tel 0722000111'), (8, 7, 'Retragere Ștefan Popescu'), (1, 1, 'Retragere STEFAN'), (2, 1, 'Cerere ioana'), (3, 1, 'Popas anulat, Bo'), (4, 2, 'Retragere Ana'),
  (5, 3, 'Cerere'), (6, 2, 'Motiv șters odată cu profilul copilului.')) rows(i, person, reason);
insert into public.payment_refunds(id, method, amount, reason, status, origin, description_snapshot)
  values (public.test_id(709), 'CARD', 100, 'Abonament închis', 'succeeded', 'ADMIN', 'Abonament · PRO');
set session_replication_role = origin;
delete from public.payments where id = public.test_id(407);
Q
expected='1. conține numele|payment_refunds|reason|2
2. plata sau persoana lipsește, de citit|payment_refunds|reason|1
3. date șterse, de citit|payment_refunds|reason|2
4. restul motivelor, de citit|payment_refunds|reason|2'
test "$(check)" = "$expected"
lookup() {
  sed '$d' /tmp/check.sql >/tmp/lookup.sql
  echo "select string_agg(reason, '|' order by reason collate \"C\") from pg_temp.written_reasons() where $1;" >>/tmp/lookup.sql
  run /tmp/lookup.sql
}
for id in 1 301 401; do
  test "$(lookup "public.test_id($id)::text in (row_id::text, payment_id::text, enrollment_id::text, profile_id::text)")" = \
    'Cerere ioana|Popas anulat, Bo|Retragere STEFAN|tel 0722000111'
done
test "$(lookup "payment_id is null and source = 'payment_refunds' and amount = 100")" = 'Retragere Ștefan Popescu'

row="$(sql -c 'select public.test_id(701)')"
before="$(sql -c "select to_jsonb(r) - 'reason' - 'updated_at' from public.payment_refunds r where id='$row'")"
correct payment_refunds "$row" reason 'Retragere STEFAN' 'Retragere' false | grep -q '"applied": false'
test "$(sql -c "select reason from public.payment_refunds where id='$row'")" = 'Retragere STEFAN'
refused payment_refunds "$row" reason 'Alt text' 'Retragere' true
refused payment_refunds "$row" reason 'Retragere STEFAN' ' x ' true
refused payment_refunds "$row" admin_name 'Retragere STEFAN' 'Retragere' true
refused payments "$row" reason 'Retragere STEFAN' 'Retragere' true
refused payment_refunds "$(sql -c 'select public.test_id(799)')" reason 'Retragere STEFAN' 'Retragere' true
correct payment_refunds "$row" reason 'Retragere STEFAN' 'Retragere' true | grep -q '"applied": true'
test "$(sql -c "select reason from public.payment_refunds where id='$row'")" = 'Retragere'
test "$(sql -c "select to_jsonb(r) - 'reason' - 'updated_at' from public.payment_refunds r where id='$row'")" = "$before"
check | grep -q '1. conține numele|payment_refunds|reason|1'

if [ "$(sql -c "select to_regclass('public.camp_cancellations') is null")" = t ]; then
  sql -c "create table public.camp_cancellations (enrollment_id uuid primary key, reason text, organizer_reason text,
    retained_reason text, reopened_reason text, cancelled_at timestamptz); alter table public.camp_cancellations owner to postgres"
  columns='' values=''
else
  columns=', retained_amount, retained_at' values=', 100, now()'
fi
row="$(sql -c 'select public.test_id(301)')"
sql -c "insert into public.camp_cancellations(enrollment_id, reason, organizer_reason, retained_reason, reopened_reason$columns)
  values ('$row', 'Vreme rea', 'Anulat pentru Ștefan', 'Cazare Pop', 'Cerere Ioana'$values)"
test "$(check | grep -c '1. conține numele|camp_cancellations')" = 3
for field in organizer_reason:'Anulat pentru Ștefan' retained_reason:'Cazare Pop' reopened_reason:'Cerere Ioana'; do
  correct camp_cancellations "$row" "${field%%:*}" "${field#*:}" 'Text corectat' true | grep -q '"applied": true'
done
test "$(check | grep -c '1. conține numele|camp_cancellations')" = 0
test "$(check | grep -c '4. restul motivelor, de citit|camp_cancellations')" = 4
echo 'Names are found in reasons and corrected on request'
