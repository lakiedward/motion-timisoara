-- Offline transaction adapter. Install only in the isolated test database.
-- The local driver opens a fresh session per transaction. No PostgREST grants.
create function private.agent_revision(a uuid,p uuid,d jsonb) returns text
language plpgsql as $$
declare
  x jsonb:=d->'args'; v text; t text; current_offer public.activities; occupied int;
begin
  if (case when x?'id' then x->>'intent'='update' and x->>'id' is not null
      else x->>'intent'='create' and x->>'heroFileId' is not null end) is not true
    then raise exception 'intent mismatch'; end if;
  select xmin::text into strict v from public.profiles where id=a and enabled and deleted_at is null
    and role=case when a=p then 'COACH' else 'CLUB' end for share;
  if d->>'tool'='save_activity' then
    t:='activity';
    if a<>p then
      select t||':'||xmin::text into strict t from public.clubs where id=p and owner_user_id=a and approved_at is not null for share;
    end if;
    if x?'id' then
      select * into current_offer from public.activities where id=(x->>'id')::uuid
        and ((a=p and coach_id=a and club_id is null) or (a<>p and club_id=p)) for update;
      if not found then return null; end if;
      select t||':'||xmin::text into strict t from public.activities where id=current_offer.id;
      select count(*) into occupied from public.enrollments where kind='ACTIVITY'
        and entity_id=current_offer.id and status in ('ACTIVE','PENDING');
      if current_offer.currency <> 'RON' or
        coalesce((x->>'startTime')::time,current_offer.start_time) >= coalesce((x->>'endTime')::time,current_offer.end_time)
        or (x->>'capacity')::int < occupied
        or (occupied>0 and ((x?'price' and (x->>'price')::bigint is distinct from current_offer.price)
          or (x?'locationId' and (x->>'locationId')::uuid is distinct from current_offer.location_id)))
        then return null; end if;
    else
      select t||':'||xmin::text into strict t from public.sports where id=(x->>'sportId')::uuid for share;
      if a<>p then
        select t||':'||cc.xmin::text||':'||cp.xmin::text||':'||u.xmin::text into strict t
          from public.club_coaches cc join public.coach_profiles cp on cp.id=cc.coach_profile_id
          join public.profiles u on u.id=cp.user_id
          where cc.club_id=p and u.id=(x->>'coachId')::uuid and u.enabled and u.deleted_at is null and u.role='COACH'
          for share of cc,cp,u;
      elsif x?'coachId' then raise insufficient_privilege;
      end if;
    end if;
  elsif a<>p and d->>'tool'='save_camp' then
    select xmin::text into strict t from public.clubs where id=p and owner_user_id=a and approved_at is not null for share;
    if x->>'id' is not null then
      select t||':'||xmin::text into strict t from public.camps where id=(x->>'id')::uuid and club_id=p for update;
    end if;
  elsif a=p and d->>'tool'='save_course' and x->>'id' is null then
    select xmin::text into strict t from public.sports where id=(x->>'sportId')::uuid for share;
  elsif a=p and d->>'tool'='save_course' then
    select xmin::text into strict t from public.courses where id=(x->>'id')::uuid and coach_id=a and club_id is null for update;
  else raise insufficient_privilege;
  end if;
  if ((a=p or d->>'tool'='save_activity') and not x?'id') or x->>'locationId' is not null then
    select t||':'||xmin::text into strict t from public.locations where id=(x->>'locationId')::uuid and is_active
      and ((a=p and club_id is null and created_by_user_id=a) or (a<>p and club_id=p)) for share;
  end if;
  return v||':'||t;
exception when no_data_found then
  if d->>'tool'='save_activity' and x?'id' then return null; end if;
  raise;
end $$;

create function private.agent_write(a uuid,p uuid,k uuid) returns jsonb language plpgsql as $$
declare
  r private.agent_request; x jsonb; d jsonb; e uuid; prices jsonb; adult jsonb; receipt jsonb;
begin
  perform public.moti_agent_state(a,p,'usage','{}');
  select * into r from private.agent_request where actor=a and payer=p and token=k and kind='prepare' for update;
  if not found then return '{"error":"CONFLICT"}'; end if;
  if r.outcome is not null then return r.outcome; end if;
  if r.state<>'ready' then return '{"error":"CONFLICT"}'; end if;
  d:=r.preview->'draft';
  x:=d->'args';
  -- Local pilot only. Polymorphic enrollment inserts have no activity FK.
  if d->>'tool'='save_activity' and x?'id' then lock table public.enrollments in share mode; end if;
  if r.preview->>'revision' is null or r.preview->>'revision' is distinct from private.agent_revision(a,p,d) or r.expires<=clock_timestamp() then
    update private.agent_request set state='stale',preview=null,outcome='{"error":"STALE"}' where token=k;
    return '{"error":"STALE"}';
  end if;
  e:=coalesce((x->>'id')::uuid,gen_random_uuid());
  perform set_config('request.jwt.claim.sub',a::text,true);
  set local role authenticated;
  if auth.uid() is distinct from a then raise insufficient_privilege; end if;
  if d->>'tool'='save_activity' and x->>'intent'='update' then
    if x - array['intent','id','name','activityDate','startTime','endTime','locationId','price','capacity'] <> '{}'
      or x - 'intent' - 'id' = '{}' then raise exception 'unsupported edit'; end if;
    update public.activities set name=coalesce(x->>'name',name),
      activity_date=coalesce((x->>'activityDate')::date,activity_date),
      start_time=coalesce((x->>'startTime')::time,start_time),
      end_time=coalesce((x->>'endTime')::time,end_time),
      location_id=coalesce((x->>'locationId')::uuid,location_id),
      price=coalesce((x->>'price')::bigint,price),
      capacity=case when x?'capacity' then (x->>'capacity')::int else capacity end
      where id=e
      and ((a=p and coach_id=a and club_id is null) or (a<>p and club_id=p));
    if not found then raise insufficient_privilege; end if;
  elsif x->>'intent'='update' and a=p then
    if x - 'intent' - 'id' - 'name' <> '{}' then raise exception 'unsupported edit'; end if;
    update public.courses set name=x->>'name' where id=e and coach_id=a and club_id is null;
    if not found then raise insufficient_privilege; end if;
  elsif x->>'intent'='update' then
    -- Title-only changes never rewrite prices, deposit, attachments or rules.
    if x - 'intent' - 'id' - 'title' <> '{}' then raise exception 'unsupported edit'; end if;
    update public.camps set title=x->>'title' where id=e and club_id=p;
    if not found then raise insufficient_privilege; end if;
  elsif x->>'currency' is distinct from 'RON' or r.preview->>'hero' is null then
    raise exception 'unsupported offer';
  elsif d->>'tool'='save_activity' then
    if (x->>'startTime')::time >= (x->>'endTime')::time or (x->>'ageFrom')::int > (x->>'ageTo')::int
      then raise exception 'invalid activity'; end if;
    insert into public.activities(id,coach_id,club_id,payment_recipient,name,sport_id,location_id,price,currency,
      capacity,description,age_from,age_to,activity_date,start_time,end_time,hero_photo_storage_path,active)
      values(e,case when a=p then a else (x->>'coachId')::uuid end,nullif(p,a),case when a=p then 'COACH' else 'CLUB' end,
      x->>'name',(x->>'sportId')::uuid,(x->>'locationId')::uuid,(x->>'price')::bigint,'RON',(x->>'capacity')::int,
      x->>'description',(x->>'ageFrom')::int,(x->>'ageTo')::int,(x->>'activityDate')::date,(x->>'startTime')::time,
      (x->>'endTime')::time,r.preview->>'hero',coalesce((x->>'active')::boolean,true));
  elsif a<>p then
    select jsonb_agg(jsonb_build_object('age_from',j->'ageFrom','age_to',j->'ageTo','components',j->'components',
      'amount',(select sum((c->>'amount')::int) from jsonb_array_elements(j->'components') c)) order by n)
      into prices from jsonb_array_elements(x->'agePrices') with ordinality as b(j,n);
    select jsonb_build_object('components',x->'adultPrice','amount',sum((c->>'amount')::int)) into adult
      from jsonb_array_elements(x->'adultPrice') c;
    perform public.save_camp_offer(e,jsonb_build_object('title',x->'title','slug','pilot-'||e,
      'period_start',x->'periodStart','period_end',x->'periodEnd','capacity',x->'capacity',
      'rules',x->'rules','description',x->'description','location_id',x->'locationId','location_text',x->'locationText',
      'allow_cash',coalesce((x->>'allowCash')::boolean,false) or coalesce(x->>'depositMode','OFF')<>'OFF',
      'deposit_mode',coalesce(x->>'depositMode','OFF'),'deposit_value',coalesce(x->'depositValue','0'),
      'camp_requirements',coalesce(x->'campRequirements','[]')),p,null,0,'RON',null,'[]','by_age',prices,adult);
    update public.camps set hero_photo_storage_path=r.preview->>'hero' where id=e and club_id=p;
    if not found then raise insufficient_privilege; end if;
  else
    insert into public.courses(id,coach_id,name,sport_id,location_id,price,price_per_session,currency,
      capacity,description,level,age_from,age_to,recurrence_rule,hero_photo_storage_path,active)
      values(e,a,x->>'name',(x->>'sportId')::uuid,(x->>'locationId')::uuid,(x->>'pricePerSession')::integer,
      (x->>'pricePerSession')::integer,'RON',(x->>'capacity')::int,x->>'description',x->>'level',
      (x->>'ageFrom')::int,(x->>'ageTo')::int,r.preview->>'rule',r.preview->>'hero',false);
    insert into public.course_occurrences(course_id,starts_at,ends_at)
      select e,(s->>'startsAt')::timestamptz,(s->>'endsAt')::timestamptz from jsonb_array_elements(r.preview->'slots') s;
    if not found then raise exception 'empty program'; end if;
    update public.courses set active=coalesce((x->>'active')::boolean,true) where id=e and coach_id=a;
    if not found then raise insufficient_privilege; end if;
  end if;
  if d->>'tool'='save_activity' then
    select r.preview || jsonb_build_object('metadata',jsonb_build_object(
      'description',description,'ageFrom',age_from,'ageTo',age_to))
      into strict r.preview from public.activities where id=e;
  end if;
  reset role;
  receipt:=jsonb_build_object('status','partial','result',jsonb_build_object('id',e,'pending','readback'));
  update private.agent_request set state='partial',preview=r.preview,outcome=receipt where token=k;
  return receipt;
end $$;

create function private.agent_verify(a uuid,p uuid,k uuid) returns jsonb language plpgsql as $$
declare r private.agent_request; e uuid; x jsonb; saved jsonb;
begin
  perform public.moti_agent_state(a,p,'usage','{}');
  select * into strict r from private.agent_request where actor=a and payer=p and token=k and kind='prepare' for update;
  if r.state<>'partial' then return r.outcome; end if;
  e:=(r.outcome#>>'{result,id}')::uuid;
  x:=r.preview#>'{draft,args}';
  perform set_config('request.jwt.claim.sub',a::text,true);
  set local role authenticated;
  if r.preview#>>'{draft,tool}'='save_activity' then
    select jsonb_build_object('id',id,'name',name,'activityDate',activity_date,'startTime',to_char(start_time,'HH24:MI'),
      'description',description,'ageFrom',age_from,'ageTo',age_to,
      'endTime',to_char(end_time,'HH24:MI'),'locationId',location_id,'sportId',sport_id,'price',price,'capacity',capacity,
      'coachId',coach_id,'clubId',club_id,'active',active,'currency',currency,'paymentRecipient',payment_recipient)
    into saved from public.activities where id=e
      and ((a=p and coach_id=a and club_id is null) or (a<>p and club_id=p))
      and jsonb_build_object('description',description,'ageFrom',age_from,'ageTo',age_to)=r.preview->'metadata'
      and (x?'id' or (name=x->>'name' and description is not distinct from (x->>'description')
      and age_from is not distinct from (x->>'ageFrom')::int and age_to is not distinct from (x->>'ageTo')::int
      and location_id=(x->>'locationId')::uuid and sport_id=(x->>'sportId')::uuid
      and coach_id=coalesce((x->>'coachId')::uuid,a) and payment_recipient=case when a=p then 'COACH' else 'CLUB' end
      and price=(x->>'price')::bigint and currency='RON' and capacity is not distinct from (x->>'capacity')::int
      and activity_date=(x->>'activityDate')::date and start_time=(x->>'startTime')::time and end_time=(x->>'endTime')::time
      and active=coalesce((x->>'active')::boolean,true) and hero_photo_storage_path=r.preview->>'hero'));
    if x?'id' and not (saved @> (x-'intent')) then return r.outcome; end if;
  elsif a=p then
    select jsonb_build_object('id',id,'name',name,'locationId',location_id,'price',price_per_session,
      'sessions',(select count(*) from public.course_occurrences where course_id=e))
      into saved from public.courses where id=e and coach_id=a and club_id is null and name=x->>'name'
      and (x?'id' or (location_id=(x->>'locationId')::uuid and price_per_session=(x->>'pricePerSession')::int
      and recurrence_rule=r.preview->>'rule' and hero_photo_storage_path=r.preview->>'hero'
      and active=coalesce((x->>'active')::boolean,true)));
    if (saved->>'sessions')::int<>jsonb_array_length(r.preview->'slots') then saved:=null; end if;
  else
    select jsonb_build_object('id',id,'title',title,'capacity',capacity,'depositMode',deposit_mode,
      'depositValue',deposit_value,'adultPrice',(select amount from public.camp_adult_prices where camp_id=e))
      into saved from public.camps where id=e and club_id=p and title=x->>'title'
      and (x?'id' or (hero_photo_storage_path=r.preview->>'hero' and capacity is not distinct from (x->>'capacity')::int
      and (select amount from public.camp_adult_prices where camp_id=e)=
        (select sum((c->>'amount')::int) from jsonb_array_elements(x->'adultPrice') c)
      and (select jsonb_agg(jsonb_build_object('ageFrom',age_from,'ageTo',age_to,'components',components)
        order by display_order) from public.camp_age_prices where camp_id=e)=x->'agePrices'
      and deposit_mode=coalesce(x->>'depositMode','OFF') and deposit_value=coalesce((x->>'depositValue')::int,0)));
  end if;
  reset role;
  if saved is null then return r.outcome; end if;
  update private.agent_request set state='succeeded',preview=null,
    outcome=jsonb_build_object('status','succeeded','result',saved) where token=k returning outcome into saved;
  return saved;
end $$;
revoke all on function private.agent_write(uuid,uuid,uuid),private.agent_verify(uuid,uuid,uuid),
  private.agent_revision(uuid,uuid,jsonb) from public,anon,authenticated,service_role;
