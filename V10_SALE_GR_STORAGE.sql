insert into storage.buckets(id,name,public,file_size_limit)
values ('v10-sale-gr','v10-sale-gr',false,31457280)
on conflict (id) do nothing;

create policy v10_sale_gr_read on storage.objects
for select to authenticated
using (bucket_id='v10-sale-gr' and (select public.is_admin()));

create policy v10_sale_gr_insert on storage.objects
for insert to authenticated
with check (bucket_id='v10-sale-gr' and (select public.is_admin())
  and name ~ '^[0-9]{4}-(0[1-9]|1[0-2])[.]xlsx$');

create policy v10_sale_gr_update on storage.objects
for update to authenticated
using (bucket_id='v10-sale-gr' and (select public.is_admin()))
with check (bucket_id='v10-sale-gr' and (select public.is_admin())
  and name ~ '^[0-9]{4}-(0[1-9]|1[0-2])[.]xlsx$');
