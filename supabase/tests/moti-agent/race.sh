#!/bin/sh
set -eu
db=$1
claim(){
  psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$db" <<'SQL'
select public.moti_agent_state(actor,payer,'confirm',jsonb_build_object('confirmationId',token)) ? 'preview'
from private.agent_request where request=md5('20')::uuid;
SQL
}
claim >/tmp/first &
pid=$!
claim >/tmp/second
wait "$pid"
test "$(cat /tmp/first /tmp/second | sort | tr -d '\n')" = ft
echo 'Two claimants, exactly one winner.'
reserve(){
  psql -XAtq -v ON_ERROR_STOP=1 -U supabase_admin -d "$db" <<'SQL'
select public.moti_agent_state(actor,payer,'reserve',jsonb_build_object('requestId',request,'maxBani',40)) ? 'id'
from private.agent_request where request=md5('31')::uuid;
SQL
}
reserve >/tmp/budget1 &
pid=$!
reserve >/tmp/budget2
wait "$pid"
test "$(cat /tmp/budget1 /tmp/budget2 | sort | tr -d '\n')" = ft
echo 'Only one reservation fits the remaining 40 bani.'
