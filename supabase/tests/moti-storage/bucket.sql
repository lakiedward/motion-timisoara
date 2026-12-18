begin;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('moti-stage','moti-stage',false,10502144,array['application/octet-stream']);
create policy moti_stage_insert on storage.objects for insert to authenticated
with check (bucket_id='moti-stage' and (storage.foldername(name))[1]=auth.uid()::text);
create policy moti_stage_read on storage.objects for select to authenticated
using (bucket_id='moti-stage' and (storage.foldername(name))[1]=auth.uid()::text);
create policy moti_stage_expired on storage.objects for delete to authenticated
using (bucket_id='moti-stage' and (storage.foldername(name))[1]=auth.uid()::text
  and created_at <= now()-interval '15 minutes');
commit;
