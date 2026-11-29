create policy v10_unit_price_insert on storage.objects
for insert to authenticated
with check (bucket_id='v10-sale-gr' and name='don-gia.xlsx' and (select public.is_admin()));

create policy v10_unit_price_update on storage.objects
for update to authenticated
using (bucket_id='v10-sale-gr' and name='don-gia.xlsx' and (select public.is_admin()))
with check (bucket_id='v10-sale-gr' and name='don-gia.xlsx' and (select public.is_admin()));
