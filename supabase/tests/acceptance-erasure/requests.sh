#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
is() { actual="$(sql -c "$1")"; test "$actual" = "$2" || { echo "Expected $2, got $actual: $1"; exit 1; }; }
refused() {
  if sql -c "$2" >/dev/null 2>/tmp/refusal; then echo "Accepted: $2"; exit 1; fi
  grep -q "$1" /tmp/refusal || { cat /tmp/refusal; exit 1; }
}
new() { sql -c "insert into private.data_requests(kind, received_on) values ('ACCEPTANCE_PROOF', public.test_day(-3)) returning number"; }
answer() { echo "select private.answer_acceptance_request($1, public.test_id(500 + $2)${3:+, $3})"; }
keep() {
  approval="$(sql -c "select ($(answer "$1" "$2" "null${3:+, $3}")) ->> 'approval'")"
  sql -c "$(answer "$1" "$2" "'$approval'${3:+, $3}")" | grep -q '"decision": "KEEP".*'
}
row() { echo "select concat_ws('|', outcome, reason, keep_until is not null, answered_on = public.test_day(0), approved_by, acceptance_id is not null) from private.data_requests where number = $1"; }
proofs='select count(*) from public.checkout_acceptances'

first="$(new)"
sql -c "$(answer "$first" 1)" | grep -q '"decision": "ERASE".*'
is "$proofs" 12
is "$(row "$first")" 'f|f'
refused 'Decizia de acum este ERASE' "$(answer "$first" 1 "'KEEP'")"
refused 'Decizia de acum este KEEP CARD_OPEN' "$(answer "$first" 5 "'ERASE'")"
refused 'data este obligatorie' "$(answer "$first" 1 "null, 'CHECKED'")"
refused 'înaintea acceptării' "$(answer "$first" 1 "null, 'PARTICIPATION', date '2026-12-11'")"
refused 'înaintea primirii cererii' "$(answer "$first" 1 "'ERASE', 'CHECKED', public.test_day(-4)")"
refused 'cel mult azi' "$(answer "$first" 1 "null, 'PARTICIPATION', public.test_day(1)")"
refused 'nu este deschisă' "$(answer 999 1 "'ERASE'")"
refused 'nu poate fi modificat' "delete from public.checkout_acceptances where id = public.test_id(501)"
sql -c "$(answer "$first" 1 "'ERASE'")" | grep -q '"applied": true'
is "$proofs" 11
is "$(row "$first")" 'ERASED|f|t|OWNER|f'
refused 'Dovada nu există' "$(answer "$first" 1 "'ERASE'")"
refused 'nu este deschisă' "$(answer "$first" 12 "'ERASE'")"

kept="$(new)"; again="$(new)"
refused 'Decizia de acum este KEEP PAID_OR_PARTICIPATED 20' "$(answer "$kept" 3 "'KEEP ENROLLMENT_ACTIVE'")"
keep "$kept" 3; keep "$again" 3
is "$(row "$kept")" 'KEPT|PAID_OR_PARTICIPATED|t|t|OWNER|t'
refused 'nu este deschisă' "$(answer "$kept" 12 "'ERASE'")"
refused 'nu poate fi modificat' "delete from public.checkout_acceptances where id = public.test_id(503)"
refused 'nu poate fi modificat' "update public.checkout_acceptances set terms_version = '9' where id = public.test_id(503)"
refused 'nu poate fi modificat' "truncate public.checkout_acceptances cascade"
dispute="$(new)"
keep "$dispute" 12 "p_dispute => true"
open="$(new)"
keep "$open" 5
is "$(row "$open")" 'KEPT|CARD_OPEN|f|t|OWNER|t'
active="$(new)"
keep "$active" 9
test "$(sql -f /tmp/due.sql | cut -d'|' -f1,2)" = "$dispute|DISPUTE
$open|CARD_OPEN"
sql -c "update public.enrollments set status = 'CANCELLED' where id = public.test_id(309)"
sql -c "create or replace function private.acceptance_retention() returns interval language sql immutable set search_path = '' as 'select interval ''1 year'''"
test "$(sql -f /tmp/due.sql | cut -d'|' -f1 | sort -n | tr '\n' ' ')" = "$kept $again $dispute $open $active "
sql -c "$(answer "$kept" 3 "'ERASE'")" >/dev/null
is "$(row "$kept")" 'ERASED|f|t|OWNER|f'
is "$(row "$again")" 'ERASED|f|t|OWNER|f'
sql -c "delete from public.children where id = public.test_id(209)"
is "select count(*) from public.enrollments where id = public.test_id(309)" 0
refused 'Decizia de acum este WAIT RECORD_MISSING' "$(answer "$active" 9 "'ERASE'")"
keep "$active" 9 "'UNKNOWN'"
is "$(row "$active")" 'KEPT|RECORD_MISSING|t|t|OWNER|t'
is "select keep_until - received_on > 80 and known = 'UNKNOWN' from private.data_requests where number = $active" t
sql -f /tmp/due.sql | grep -q "^$active|" && exit 1
sql -c "update private.data_requests set received_on = public.test_day(-93) where number = $active"
sql -f /tmp/due.sql | grep -q "^$active|RECORD_MISSING"
sql -c "$(answer "$active" 9 "'ERASE', 'CHECKED', public.test_day(0)")" >/dev/null
is "select known || (known_on = public.test_day(0)) from private.data_requests where number = $active" CHECKEDtrue
is "$(row "$active")" 'ERASED|f|t|OWNER|f'
sql -c "$(answer "$dispute" 12 "'ERASE'")" >/dev/null
is "$proofs" 8
told="$(new)"; other="$(new)"
keep "$told" 10 "'PARTICIPATION', public.test_day(-5)"
is "select keep_until = (public.test_day(-5) + private.acceptance_retention())::date from private.data_requests where number = $told" t
refused 'Decizia de acum este KEEP PAID_OR_PARTICIPATED' "$(answer "$other" 10 "'ERASE'")"
sql -f /tmp/due.sql | grep -q "^$told|" && exit 1
sql -c "update private.data_requests set known_on = public.test_day(-400) where number = $told"
sql -f /tmp/due.sql | grep -q "^$told|PAID_OR_PARTICIPATED"
sql -c "$(answer "$told" 10 "'ERASE'")" >/dev/null
sql -c "$(answer "$open" 5 "'ERASE', p_closed => array['pi_5']")" >/dev/null
is "$(row "$open")" 'ERASED|f|t|OWNER|f'
is "$proofs" 6
is "select count(*) from private.data_requests where acceptance_id is not null" 0

refused data_requests_explained_check "update private.data_requests set reason = 'DISPUTE' where number = $first"
refused data_requests_approved_check "insert into private.data_requests(kind, received_on, answered_on, outcome) values ('UNPAID_PAYMENT', current_date, current_date, 'ERASED')"
refused data_requests_kind_outcome_check "insert into private.data_requests(kind, received_on, answered_on, outcome, approved_by, approved_on) values ('NOTIFICATION_RESUME', current_date, current_date, 'ERASED', 'OWNER', current_date)"

search() { sed "s/'REFERINTA'/'$1'/; s/'OFERTA'/'$2'/; s/'AAAA-LL-ZZ'/'$3'/; s/'METODA'/'$4'/" /tmp/search.sql >/tmp/find.sql; sql -f /tmp/find.sql | cut -d'|' -f2-4,6,7; }
test "$(search pi_6 - x x | cut -d'|' -f1-4)" = 'Tabără viitoare|2026-12-12|CARD|nu'
test "$(search x 'tabără v' 2026-12-12 CARD | wc -l)" = 2
test "$(search x 'curs de' 2026-12-12 CASH)" = 'Curs de înot|2026-12-12|CASH|nu|ERASE'
test -z "$(search x 'curs de' 2026-12-11 CASH)"

pending="$(new)"
sql -c "begin; insert into public.attendance(occurrence_id, child_id, status) values (public.test_id(37), public.test_id(208), 'PRESENT'); select pg_sleep(2); commit" >/dev/null &
present=$!
until [ "$(sql -c "select count(*) from pg_stat_activity where wait_event = 'PgSleep'")" = 1 ]; do sleep 0.05; done
refused 'Decizia de acum este KEEP' "$(answer "$pending" 8 "'ERASE'")"
wait "$present"
sql -c "delete from public.attendance where child_id = public.test_id(208)"
sql -c "begin; update public.payments set status = 'SUCCEEDED', paid_at = now() where id = public.test_id(408); select pg_sleep(2); commit" >/dev/null &
payment=$!
until [ "$(sql -c "select count(*) from pg_stat_activity where wait_event = 'PgSleep'")" = 1 ]; do sleep 0.05; done
refused 'Decizia de acum este KEEP' "$(answer "$pending" 8 "'ERASE'")"
wait "$payment"

sql -c "set session_replication_role = replica;
  update public.payments set status = 'PARTIAL', amount_refunded = 100 where id = public.test_id(404);
  insert into public.payment_refunds(id, payment_id, method, amount, reason, status, origin, admin_user_id, admin_name, created_at, updated_at)
  values (public.test_id(600), public.test_id(404), 'CARD', 100, 'Rambursare Nume 4', 'succeeded', 'ADMIN', public.test_id(19), 'Nume 19', now() - interval '360 days', now() - interval '360 days')"
promise="$(new)"
keep "$promise" 4
promised="select keep_until = ((now() - interval '360 days') at time zone 'Europe/Bucharest' + private.acceptance_retention())::date from private.data_requests where number = $promise"
same="select review ->> 'keep_until' = request.keep_until::text from private.data_requests request, private.review_acceptance(request.acceptance_id) review where number = $promise"
is "$promised" t
sql -c "update public.profiles set deleted_at = now() where id = public.test_id(19)"
is "select admin_name is null and updated_at > now() - interval '1 hour' from public.payment_refunds where id = public.test_id(600)" t
is "$same" t
sql -c "begin; set local request.jwt.claim.sub = '$(sql -c 'select public.test_id(4)')'; select public.delete_my_account(); commit" | grep -q anonymized
is "select reason || (updated_at > now() - interval '1 hour') from public.payment_refunds where id = public.test_id(600)" 'Motiv șters odată cu contul.true'
is "$same" t
sql -f /tmp/due.sql | grep -q "^$promise|" && exit 1
sql -c "update private.data_requests set keep_until = public.test_day(0) where number = $promise"
sql -f /tmp/due.sql | grep -q "^$promise|PAID_OR_PARTICIPATED"
keep "$promise" 4
is "$promised" t
sql -f /tmp/due.sql | grep -q "^$promise|" && exit 1
echo 'Acceptance proofs are erased only on request, with an approved and unchanged decision'
