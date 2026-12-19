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
row() { echo "select concat_ws('|', outcome, reason, keep_until is not null, answered_on = public.test_day(0), approved_by, acceptance_id is not null) from private.data_requests where number = $1"; }
proofs='select count(*) from public.checkout_acceptances'

first="$(new)"
sql -c "$(answer "$first" 1)" | grep -q '"decision": "ERASE".*'
is "$proofs" 12
is "$(row "$first")" 'f|f'
refused 'Decizia de acum este ERASE' "$(answer "$first" 1 "'KEEP'")"
refused 'Decizia de acum este WAIT' "$(answer "$first" 5 "'ERASE'")"
refused 'Decizia de acum este WAIT' "$(answer "$first" 5 "'WAIT'")"
refused 'nu este deschisă' "$(answer 999 1 "'ERASE'")"
refused 'nu poate fi modificat' "delete from public.checkout_acceptances where id = public.test_id(501)"
sql -c "$(answer "$first" 1 "'ERASE'")" | grep -q '"applied": true'
is "$proofs" 11
is "$(row "$first")" 'ERASED|f|t|OWNER|f'
refused 'Dovada nu există' "$(answer "$first" 1 "'ERASE'")"
refused 'nu este deschisă' "$(answer "$first" 12 "'ERASE'")"

kept="$(new)"; again="$(new)"
sql -c "$(answer "$kept" 3 "'KEEP'"); $(answer "$again" 3 "'KEEP'")" >/dev/null
is "$(row "$kept")" 'KEPT|PAID_OR_PARTICIPATED|t|t|OWNER|t'
refused 'nu este deschisă' "$(answer "$kept" 12 "'ERASE'")"
refused 'nu poate fi modificat' "delete from public.checkout_acceptances where id = public.test_id(503)"
refused 'nu poate fi modificat' "update public.checkout_acceptances set terms_version = '9' where id = public.test_id(503)"
refused 'nu poate fi modificat' "truncate public.checkout_acceptances cascade"
dispute="$(new)"
sql -c "$(answer "$dispute" 12 "'KEEP', 'DISPUTE'")" >/dev/null
active="$(new)"
sql -c "$(answer "$active" 9 "'KEEP'")" >/dev/null
test "$(sql -f /tmp/due.sql | cut -d'|' -f1,2)" = "$dispute|DISPUTE"
sql -c "update public.enrollments set status = 'CANCELLED' where id = public.test_id(309)"
sql -c "create or replace function private.acceptance_retention() returns interval language sql immutable set search_path = '' as 'select interval ''1 year'''"
test "$(sql -f /tmp/due.sql | cut -d'|' -f1 | sort -n | tr '\n' ' ')" = "$kept $again $dispute $active "
sql -c "$(answer "$kept" 3 "'ERASE'")" >/dev/null
is "$(row "$kept")" 'ERASED|f|t|OWNER|f'
is "$(row "$again")" 'ERASED|f|t|OWNER|f'
sql -c "$(answer "$active" 9 "'ERASE'")" >/dev/null
sql -c "$(answer "$dispute" 12 "'ERASE'")" >/dev/null
is "$proofs" 8
is "select count(*) from private.data_requests where acceptance_id is not null" 0

refused data_requests_explained_check "update private.data_requests set reason = 'DISPUTE' where number = $first"
refused data_requests_approved_check "insert into private.data_requests(kind, received_on, answered_on, outcome) values ('UNPAID_PAYMENT', current_date, current_date, 'ERASED')"
refused data_requests_kind_outcome_check "insert into private.data_requests(kind, received_on, answered_on, outcome, approved_by, approved_on) values ('NOTIFICATION_RESUME', current_date, current_date, 'ERASED', 'OWNER', current_date)"

search() { sed "s/'REFERINTA'/'$1'/; s/'OFERTA'/'$2'/; s/'AAAA-LL-ZZ'/'$3'/; s/'METODA'/'$4'/" /tmp/search.sql >/tmp/find.sql; sql -f /tmp/find.sql | cut -d'|' -f2-4,6,7; }
test "$(search pi_5 - x x)" = 'Tabără viitoare|2026-12-12|CARD|nu|WAIT CARD_OPEN'
test "$(search x 'tabără v' 2026-12-12 CARD | wc -l)" = 3
test "$(search x 'curs de' 2026-12-12 CASH)" = 'Curs de înot|2026-12-12|CASH|nu|ERASE'
test -z "$(search x 'curs de' 2026-12-11 CASH)"

pending="$(new)"
sql -c "begin; update public.payments set status = 'SUCCEEDED', paid_at = now() where id = public.test_id(408); select pg_sleep(2); commit" >/dev/null &
payment=$!
until [ "$(sql -c "select count(*) from pg_stat_activity where wait_event = 'PgSleep'")" = 1 ]; do sleep 0.05; done
refused 'Decizia de acum este KEEP' "$(answer "$pending" 8 "'ERASE'")"
wait "$payment"
echo 'Acceptance proofs are erased only on request, with an approved and unchanged decision'
