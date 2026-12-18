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
