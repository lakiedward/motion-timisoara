#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
erase() {
  id="$(sql -c "select public.test_id($1)")"
  sed "s/'PROFILE_ID', false/'$id', $2/" /tmp/erase.sql >/tmp/run.sql
  sql -f /tmp/run.sql 2>/tmp/refusal
}
refused() {
  before="$(sql -c "select count(*) from public.payments")"
  if erase "$1" true >/dev/null; then echo "Erased $1"; exit 1; fi
  grep -q "$2" /tmp/refusal || { cat /tmp/refusal; exit 1; }
  test "$(sql -c "select count(*) from public.payments")" = "$before"
}
left() { sql -c "select (select count(*) from auth.users where id=public.test_id($1)) || ':' || (select count(*) from public.payments where id=public.test_id(400+$1))"; }

refused 1 'nu este un cont de părinte șters'
for i in 1 2 3 5 7 12 14; do sql -c "begin; set local role authenticated; select public.test_delete($i); commit" >/dev/null; done
refused 1 'nu este închisă la Stripe'
for i in 1 2 5 7 12 14; do sql -c "select public.finish_payment_release('cs_test_$i')" >/dev/null; done
sql -c "select public.test_stripe(3)" >/dev/null
refused 3 'trebuie restituită'
sql -c "update public.payments set refund_required_at=null where id=public.test_id(403)"
refused 3 'nicio plată cu cardul închisă'

erase 1 false | grep -q '"stripe_references": \["cs_test_1"\]'
test "$(left 1)" = 1:1
for i in 1 5 7 12 14; do
  erase "$i" true | grep -q '"account_deleted": true'
  test "$(left "$i")" = 0:0
done
sql -c "set session_replication_role=replica; insert into public.checkout_acceptances(user_id, kind, entity_id, enrollment_ids, payment_method, terms_version, terms_sha256)
  values (public.test_id(2), 'COURSE', public.test_id(1000), array[public.test_id(302)], 'CARD', '1.4', repeat('a', 64))"
erase 2 true | grep -q '"account_deleted": false'
test "$(left 2)" = 1:0
test "$(left 3)" = 1:1
test "$(left 4)" = 1:1
echo 'Unpaid payments of deleted accounts are erased on request'
