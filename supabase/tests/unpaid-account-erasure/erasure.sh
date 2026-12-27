#!/bin/sh
set -eu

database="$1"
sql() { psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$database" "$@"; }
erase() {
  id="$(sql -c "select public.test_id($1)")"
  references="${3:-'cs_test_$1'}"
  sed "s/'PROFILE_ID', false/'$id', $2/; s/'REFERINTE_VERIFICATE'/$references/" /tmp/erase.sql >/tmp/run.sql
  psql -XAtq -v ON_ERROR_STOP=1 -U postgres -d "$database" -f /tmp/run.sql 2>/tmp/refusal
}
refused() {
  before="$(sql -c "select count(*) from public.payments")"
  if erase "$1" true "${3:-}" >/dev/null; then echo "Erased $1"; exit 1; fi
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
refunded() { sql -c "set session_replication_role=replica; update public.payments set status='$1', amount_refunded=$2 where id=public.test_id(403)"; }
refunded PARTIAL 100
refused 3 'trebuie restituită'
refunded REFUNDED 5000
refused 3 'nicio plată cu cardul închisă'

erase 1 false | grep -q '"stripe_references": \["cs_test_1"\]'
refused 1 'diferă de cele de acum' "'cs_test_1', 'cs_other'"
refused 1 'diferă de cele de acum' "'REFERINTE_VERIFICATE'"
refused 1 'diferă de cele de acum' NULL

sql -c "set session_replication_role=replica;
  insert into public.children(id, parent_id, name, birth_date) values (public.test_id(601), public.test_id(1), 'Copil șters', '2016-01-01');
  insert into public.enrollments(id, kind, entity_id, child_id, status)
    values (public.test_id(602), 'COURSE', public.test_id(1000), public.test_id(601), 'CANCELLED');
  insert into public.payments(id, enrollment_id, method, amount, currency, status)
    values (public.test_id(501), public.test_id(602), 'CARD', 7000, 'RON', 'FAILED')"
missing="paymentId:$(sql -c 'select public.test_id(501)')"
erase 1 false | grep -q "\"stripe_references\": \[\"cs_test_1\", \"$missing\"\]"
refused 1 'diferă de cele de acum'
sql -c "update public.payments set gateway_txn_id='pi_open' where id=public.test_id(501)"
refused 1 'nu este închisă la Stripe' "'cs_test_1', '$missing'"
search() { sed "s/'REFERINTA'/'$1'/; s/ 0::BIGINT/ $2::BIGINT/; s/'AAAA-LL-ZZ'/'$3'/" /tmp/search.sql >/tmp/find.sql; psql -XAtq -v ON_ERROR_STOP=1 -U postgres -d "$database" -f /tmp/find.sql; }
test "$(search pi_open 0 x | cut -d'|' -f2,3,6)" = 'pi_open|7000|nu'
sql -c "update public.payments set gateway_txn_id='cs_test_1', release_confirmed_at=now() where id=public.test_id(501);
  update public.payments set created_at='2026-12-11 22:30+00' where id in (public.test_id(401), public.test_id(501), public.test_id(412), public.test_id(404));
  update public.payments set amount=12000, release_confirmed_at=null where id=public.test_id(412)"
test "$(search x 12000 2026-12-12 | cut -d'|' -f2-6 | LC_ALL=C sort)" = 'cs_test_12|12000|2026-12-12|ofertă ștearsă|nu
cs_test_1|12000|2026-12-12|ofertă ștearsă|da'
test -z "$(search x 12000 2026-12-11)"
test -z "$(search cs_test_4 0 x)"
search cs_test_7 0 x | grep -q '|Concurs|da$'
sql -c "update public.payments set release_confirmed_at=now() where id=public.test_id(412)"

sql -c "insert into public.invoices(payment_id, invoice_type, issuer_type) values (public.test_id(405), 'CAMP', 'PLATFORM')"
refused 5 'are factură'
sql -c "delete from public.invoices"
test "$(left 1)" = 1:1
for i in 1 5 7 12 14; do
  erase "$i" true >/tmp/result
  grep -q '"account_deleted": true' /tmp/result
  grep -q "\"stripe_references\": \[\"cs_test_$i\"\]" /tmp/result
  test "$(left "$i")" = 0:0
done
sql -c "set session_replication_role=replica; insert into public.checkout_acceptances(user_id, kind, entity_id, enrollment_ids, payment_method, terms_version, terms_sha256)
  values (public.test_id(2), 'COURSE', public.test_id(1000), array[public.test_id(302)], 'CARD', '1.4', repeat('a', 64))"
erase 2 true | grep -q '"account_deleted": false'
test "$(left 2)" = 1:0
test "$(left 3)" = 1:1
test "$(left 4)" = 1:1
echo 'Unpaid payments of deleted accounts are erased on request'
