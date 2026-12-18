create function public.moti_media_state(a uuid, p uuid, op text, payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
  if op = 'prepare' then
    if coalesce(payload->>'digest','') !~ '^media:[a-f0-9]{64}$'
      or coalesce(payload#>>'{preview,draft,tool}','') not in ('add_gallery_photo','set_rules_file')
      then raise insufficient_privilege; end if;
  elsif op in ('confirm','cancel','finish','running') then
    if not exists (
      select 1 from private.agent_request
      where actor=a and payer=p and token=(payload->>'confirmationId')::uuid
        and kind='prepare' and digest like 'media:%'
        and (op <> 'running' or (state='running' and expires>clock_timestamp()))
    ) then return '{"error":"CONFLICT"}'; end if;
    if op='running' then return '{"running":true}'; end if;
  elsif op is distinct from 'usage' then raise insufficient_privilege;
  end if;
  return public.moti_agent_state(a,p,op,payload);
end $$;
revoke all on function public.moti_media_state(uuid,uuid,text,jsonb) from public,anon,authenticated;
