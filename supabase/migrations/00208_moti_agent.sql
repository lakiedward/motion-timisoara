-- No pilot rows by default. Only the server can advance a request.
create table private.agent_budget (
  payer uuid primary key, budget integer not null check (budget>=0),
  internal_limit integer not null check (internal_limit>=0)
);
create table private.agent_location (
  actor uuid references public.profiles on delete cascade, payer uuid,
  location uuid not null references public.locations on delete cascade,
  primary key(actor,payer)
);
create table private.agent_request (
  actor uuid references public.profiles on delete cascade, payer uuid, request uuid,
  kind text not null, digest text not null, token uuid unique default gen_random_uuid(),
  state text not null, expires timestamptz not null default now()+interval '10 minutes',
  preview jsonb, outcome jsonb, created timestamptz default now(),
  primary key(actor,payer,request)
);
create table private.agent_call (
  id uuid primary key default gen_random_uuid(), actor uuid not null, payer uuid not null,
  request uuid not null, period date not null, reserved integer not null check(reserved>0),
  actual integer check(actual>=0), accounted integer check(accounted between 0 and reserved),
  unknown_cost boolean not null default false, success boolean, billable integer not null default 0 check(billable=0)
);
create index agent_usage on private.agent_call(payer,period);
alter table private.agent_budget enable row level security;
alter table private.agent_location enable row level security;
alter table private.agent_request enable row level security;
alter table private.agent_call enable row level security;
revoke all on private.agent_call,private.agent_budget,private.agent_location,private.agent_request from public,anon,authenticated;

create function public.moti_agent_state(p_actor uuid,p_payer uuid,p_op text,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  m date:=date_trunc('month',now() at time zone 'Europe/Bucharest')::date;
  cap integer; internal_cap integer; exposure bigint; spent bigint; held bigint; n integer; loc uuid;
  rid uuid:=(p_data->>'requestId')::uuid;
  r private.agent_request; cid uuid; overrun boolean; uncertain boolean;
begin
  if not exists(select 1 from public.profiles p where p.id=p_actor and p.enabled and p.deleted_at is null
    and ((p.role='COACH' and p_payer=p_actor) or (p.role='CLUB' and exists(
      select 1 from public.clubs where id=p_payer and owner_user_id=p_actor and approved_at is not null)))) then
    raise insufficient_privilege;
  end if;
  select budget,internal_limit into cap,internal_cap from private.agent_budget where payer=p_payer for update;
  if not found then raise insufficient_privilege; end if;
  update private.agent_request set state='expired',preview=null
    where actor=p_actor and payer=p_payer and state='ready' and expires<=clock_timestamp();
  -- Release abandoned reservations, retain the call for a late cost report.
  update private.agent_request set state='abandoned'
    where payer=p_payer and state='planning' and expires<=clock_timestamp();
  update private.agent_call c set unknown_cost=true,accounted=0
    where c.payer=p_payer and c.actual is null and c.accounted is null and exists(
      select from private.agent_request q where q.actor=c.actor and q.payer=c.payer
        and q.request=c.request and q.state='abandoned');
  if p_op like 'memory.%' then
    if p_op in ('memory.set','memory.delete') then
      insert into private.agent_request(actor,payer,request,kind,digest,state)
        values(p_actor,p_payer,rid,p_op,'once','done') on conflict do nothing;
      if not found then return '{"error":"CONFLICT"}'; end if;
    end if;
    if p_op='memory.set' then
      loc:=(p_data->>'locationId')::uuid;
      if not exists(select 1 from public.locations where id=loc and is_active and
         ((club_id=p_payer and p_actor<>p_payer) or (created_by_user_id=p_actor and club_id is null and p_actor=p_payer))) then
        raise insufficient_privilege;
      end if;
      insert into private.agent_location values(p_actor,p_payer,loc)
        on conflict(actor,payer) do update set location=excluded.location;
    elsif p_op='memory.delete' then
      delete from private.agent_location where actor=p_actor and payer=p_payer;
    end if;
    select l.id into loc from private.agent_location a join public.locations l on l.id=a.location
      where a.actor=p_actor and a.payer=p_payer and l.is_active and
        ((l.club_id=p_payer and p_actor<>p_payer) or (l.created_by_user_id=p_actor and l.club_id is null and p_actor=p_payer));
    return jsonb_build_object('locationId',loc);
  elsif p_op in ('usage','reserve') then
    -- Guard all provider costs, even failures. Unreconciled calls retain their
    -- maximum exposure internally without holding customer funds after expiry.
    select coalesce(sum(coalesce(actual,reserved)),0),coalesce(sum(accounted),0),coalesce(sum(reserved) filter(where accounted is null),0),
      coalesce(bool_or(actual>reserved),false),coalesce(bool_or(unknown_cost),false)
      into exposure,spent,held,overrun,uncertain from private.agent_call where payer=p_payer and period=m;
    if p_op='usage' then
      return jsonb_build_object('month',to_char(m,'YYYY-MM'),'usedBani',spent,'reservedBani',held,
        'budgetBani',cap,'overrun',overrun,'unknownCost',uncertain,'warning',(spent+held)*5>=cap::bigint*4,'blocked',spent+held>=cap,'billableBani',0);
    end if;
    n:=(p_data->>'maxBani')::integer;
    if spent+held+n>cap then return '{"error":"LIMIT"}'; end if;
    if exposure+n>internal_cap then return '{"error":"PROTECTION_LIMIT"}'; end if;
    if not exists(select 1 from private.agent_request where actor=p_actor and payer=p_payer
      and request=rid and state='planning' and expires>clock_timestamp()) then return '{"error":"CONFLICT"}'; end if;
    insert into private.agent_call(actor,payer,request,period,reserved) values(p_actor,p_payer,rid,m,n) returning id into cid;
    return jsonb_build_object('id',cid);
  elsif p_op='settle' then
    n:=(p_data->>'actualBani')::integer;
    -- Unknown usage holds its reservation until expiry. Released calls can only
    -- update internal cost, never reclaim a budget already used by another call.
    update private.agent_call set actual=n,success=coalesce(success,(p_data->>'success')::boolean),
      unknown_cost=n is null, accounted=case when n is null then null
        when (p_data->>'success')::boolean is true and success is distinct from false
          then coalesce(accounted,least(n,reserved))
        else 0 end
      where id=(p_data->>'id')::uuid and actor=p_actor and payer=p_payer and request=rid and actual is null
        and (n is not null or (not unknown_cost and p_data->>'success'='false'))
      returning actual>reserved into overrun;
    if not found then return '{"error":"CONFLICT"}'; end if;
    return jsonb_build_object('overrun',coalesce(overrun,false),'unknownCost',n is null);
  elsif p_op='history' then
    return jsonb_build_object('items',coalesce((select jsonb_agg(x) from (
      select token as "confirmationId",created,state as status,outcome from private.agent_request
      where actor=p_actor and payer=p_payer and kind='prepare' order by created desc limit 30)x),'[]'));
  elsif p_op in ('plan','prepare') then
    insert into private.agent_request(actor,payer,request,kind,digest,state,preview)
      values(p_actor,p_payer,rid,p_op,p_data->>'digest',case when p_op='plan' then 'planning' else 'ready' end,p_data->'preview')
      on conflict do nothing returning * into r;
    if found then
      -- The payer lock above serializes replacement with cancel and confirm.
      -- Only a new request supersedes a preview. Replays never revive old tokens.
      update private.agent_request set state='cancelled',preview=null
        where actor=p_actor and payer=p_payer and kind='prepare' and state='ready' and request<>rid;
    else
      select * into r from private.agent_request where actor=p_actor and payer=p_payer and request=rid;
      if p_op='plan' or r.kind<>p_op or r.digest<>p_data->>'digest' or r.state<>'ready' or r.expires<=now()
        then return '{"error":"CONFLICT"}'; end if;
    end if;
    return jsonb_build_object('confirmationId',r.token,'expiresAt',r.expires);
  end if;
  select * into r from private.agent_request where actor=p_actor and payer=p_payer and kind='prepare'
    and token=(p_data->>'confirmationId')::uuid for update;
  if not found then return '{"error":"CONFLICT"}'; end if;
  if p_op='cancel' and r.state='cancelled' then return '{"status":"cancelled"}'; end if;
  if p_op='finish' and r.state='running' then
    update private.agent_request set state=p_data->'outcome'->>'status',outcome=p_data->'outcome',preview=null where token=r.token;
    return '{}';
  elsif p_op='confirm' and r.outcome is not null then return jsonb_build_object('cached',r.outcome);
  elsif p_op in ('confirm','cancel') and r.state='ready' and r.expires>clock_timestamp() then
    update private.agent_request set state=case when p_op='cancel' then 'cancelled' else 'running' end,preview=null where token=r.token;
    if p_op='cancel' then return '{"status":"cancelled"}'; end if;
    return jsonb_build_object('preview',r.preview);
  end if;
  return '{"error":"CONFLICT"}';
end $$;
revoke all on function public.moti_agent_state(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.moti_agent_state(uuid,uuid,text,jsonb) to service_role;
