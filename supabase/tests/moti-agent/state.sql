begin;
create function pg_temp.u(i int) returns uuid language sql as $$select md5(i::text)::uuid$$;
set local session_replication_role=replica;
insert into public.profiles(id,email,name,role,enabled)
select md5(i::text)::uuid,i||'@local.test','Test',r,true
from unnest(array['PARENT','COACH','CLUB']) with ordinality t(r,i);
insert into public.clubs(id,name,owner_user_id,approved_at) values(pg_temp.u(11),'Test',pg_temp.u(3),now());
insert into public.locations(id,name,type,created_by_user_id,is_active) values(pg_temp.u(10),'Test','POOL',pg_temp.u(2),true);
set local session_replication_role=origin;
select set_config('request.jwt.claim.sub',pg_temp.u(2)::text,true);
set local role authenticated;
do $$ begin
  assert exists(select from public.my_profile() where id=auth.uid() and role='COACH' and enabled and deleted_at is null);
  assert (select count(*)=4 from pg_class where relnamespace='private'::regnamespace
    and relname in ('agent_call','agent_request','agent_location','agent_budget') and relrowsecurity);
end $$;
reset role;
insert into private.agent_budget values(pg_temp.u(2),100,100),(pg_temp.u(11),50,100);
create function pg_temp.act(op text,d jsonb default '{}',a int default 2,p int default 2)
returns jsonb language sql as $$ select public.moti_agent_state(pg_temp.u(a),pg_temp.u(p),op,d) $$;
do $$
declare req jsonb:=jsonb_build_object('requestId',pg_temp.u(7),'digest','x'); c jsonb; k jsonb; loc jsonb:=jsonb_build_object('locationId',pg_temp.u(10),'requestId',pg_temp.u(16));
begin
assert not has_function_privilege('authenticated','public.moti_agent_state(uuid,uuid,text,jsonb)','execute');
assert not has_function_privilege('anon','public.moti_agent_state(uuid,uuid,text,jsonb)','execute');
begin perform pg_temp.act('usage','{}',1,2); raise exception 'parent'; exception when insufficient_privilege then null; end;
begin perform pg_temp.act('usage','{}',2,11); raise exception 'wrong payer'; exception when insufficient_privilege then null; end;
assert pg_temp.act('memory.set',loc)=loc-'requestId';
assert pg_temp.act('memory.get')=loc-'requestId';
assert pg_temp.act('memory.get','{}',3,11)->>'locationId' is null;
assert pg_temp.act('memory.delete',jsonb_build_object('requestId',pg_temp.u(17)))->>'locationId' is null;
assert pg_temp.act('memory.set',loc)?'error';
assert pg_temp.act('memory.get')->>'locationId' is null;
perform pg_temp.act('plan',req);
assert pg_temp.act('plan',req)?'error';
k:=pg_temp.act('reserve',req||'{"maxBani":80}');
assert pg_temp.act('usage')->>'warning'='true';
assert pg_temp.act('reserve',req||'{"maxBani":21}')->>'error'='LIMIT';
perform pg_temp.act('settle',req||k||'{"actualBani":20,"success":false}');
assert pg_temp.act('settle',req||k||'{"actualBani":20,"success":false}')?'error';
assert pg_temp.act('usage') @> '{"usedBani":0,"reservedBani":0,"blocked":false,"warning":false}';
k:=pg_temp.act('reserve',req||'{"maxBani":80}');
perform pg_temp.act('settle',req||k||'{"actualBani":80,"success":true}');
assert pg_temp.act('usage') @> '{"usedBani":80,"blocked":false,"billableBani":0}';
assert pg_temp.act('reserve',req||'{"maxBani":1}')->>'error'='PROTECTION_LIMIT';
assert pg_temp.act('usage','{}',3,11)->>'usedBani'='0';
req:=req||jsonb_build_object('requestId',pg_temp.u(8),'preview','{"version":"1"}'::jsonb);
c:=pg_temp.act('prepare',req);
assert c=pg_temp.act('prepare',req);
assert pg_temp.act('prepare',req||'{"digest":"y"}')?'error';
assert pg_temp.act('confirm',c,3,11)?'error';
assert pg_temp.act('confirm',c)?'preview';
assert pg_temp.act('confirm',c)?'error';
perform pg_temp.act('finish',c||'{"outcome":{"status":"succeeded"}}');
assert pg_temp.act('confirm',c)?'cached';
c:=pg_temp.act('prepare',req||jsonb_build_object('requestId',pg_temp.u(9)));
perform pg_temp.act('cancel',c);
assert pg_temp.act('confirm',c)?'error';
c:=pg_temp.act('prepare',req||jsonb_build_object('requestId',pg_temp.u(12)));
update private.agent_request set expires=now()-interval '1 minute';
assert pg_temp.act('confirm',c)?'error';
end $$;
select public.moti_agent_state(pg_temp.u(2),pg_temp.u(2),'prepare',
  jsonb_build_object('requestId',pg_temp.u(20),'digest','race','preview','{"version":"2"}'::jsonb));
do $$
declare q jsonb:=jsonb_build_object('requestId',pg_temp.u(30),'digest','held','maxBani',50); h jsonb;
begin
  perform pg_temp.act('plan',q,3,11);
  h:=pg_temp.act('reserve',q,3,11);
  assert pg_temp.act('usage','{}',3,11) @> '{"blocked":true,"reservedBani":50}';
  update private.agent_request set expires=now()-interval '1 second' where request=pg_temp.u(30);
  assert pg_temp.act('usage','{}',3,11) @> '{"blocked":false,"reservedBani":0}';
  assert pg_temp.act('reserve',q,3,11)?'error';
  perform pg_temp.act('settle',q||h||'{"actualBani":3,"success":false}',3,11);
  assert pg_temp.act('usage','{}',3,11) @> '{"usedBani":0,"billableBani":0}';
  assert pg_temp.act('settle',q||h||'{"actualBani":3,"success":false}',3,11)?'error';
  assert (select actual=3 and accounted=0 from private.agent_call where id=(h->>'id')::uuid);
  q:=q||jsonb_build_object('requestId',pg_temp.u(31),'maxBani',10);
  perform pg_temp.act('plan',q,3,11);
  h:=pg_temp.act('reserve',q,3,11);
  perform pg_temp.act('settle',q||h||'{"actualBani":null,"success":false}',3,11);
  assert pg_temp.act('usage','{}',3,11) @> '{"reservedBani":10,"unknownCost":true}';
  assert pg_temp.act('settle',q||h||'{"actualBani":17,"success":false}',3,11) @> '{"overrun":true}';
  assert pg_temp.act('settle',q||h||'{"actualBani":17,"success":false}',3,11)?'error';
  assert (select actual=17 and accounted=0 and not success and billable=0 from private.agent_call where id=(h->>'id')::uuid);
  assert pg_temp.act('usage','{}',3,11) @> '{"reservedBani":0,"usedBani":0,"overrun":true,"unknownCost":false}';
  -- A failed call reconciled before expiry leaves the whole customer allowance available.
  h:=pg_temp.act('reserve',q||'{"maxBani":50}',3,11);
  assert h?'id';
  perform pg_temp.act('settle',q||h||'{"actualBani":0,"success":false}',3,11);
  -- A distinct, successful overrun counts only up to the reservation.
  h:=pg_temp.act('reserve',q,3,11);
  assert pg_temp.act('settle',q||h||'{"actualBani":17,"success":true}',3,11) @> '{"overrun":true}';
  assert (select actual=17 and accounted=10 and success and billable=0 from private.agent_call where id=(h->>'id')::uuid);
  assert pg_temp.act('usage','{}',3,11) @> '{"reservedBani":0,"usedBani":10,"billableBani":0}';
  assert (select sum(actual)=37 and sum(accounted)=10 from private.agent_call where payer=pg_temp.u(11));
end $$;
commit;
