alter table public.bc add column if not exists hsd_ngay integer check (hsd_ngay > 0);

CREATE OR REPLACE FUNCTION public.v10_bc_finalize(p_upload_id uuid, p_expected integer)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n integer;
  first_row integer;
  last_row integer;
  inserted integer;
begin
  if auth.uid() is null or not exists (
    select 1 from public.users
    where id = auth.uid() and upper(vai_tro) = 'ADMIN'
  ) then
    raise exception 'Chỉ Admin được thay thế BC';
  end if;

  if p_upload_id is null or p_expected is null
     or p_expected not between 1 and 100000 then
    raise exception 'Số dòng BC không hợp lệ';
  end if;

  perform pg_advisory_xact_lock(hashtext('v10_replace_bc'));
  perform pg_advisory_xact_lock(
    hashtext('v10_bc_stage'), hashtext(p_upload_id::text)
  );

  select count(*), min(row_no), max(row_no)
  into n, first_row, last_row
  from public.v10_bc_upload_stage
  where upload_id = p_upload_id;

  if n <> p_expected or first_row is distinct from 0
     or last_row is distinct from (p_expected - 1) then
    raise exception 'Chưa nhận đủ dữ liệu BC: %/% dòng', n, p_expected;
  end if;

  delete from public.bc where true;

  insert into public.bc (ma_sp, barcode, ten_sp, khu_vuc, dvt_co_ban, sl_dem, hsd_ngay)
  select p.payload->>'ma_sp',
         p.payload->>'barcode',
         p.payload->>'ten_sp',
         p.payload->>'khu_vuc',
         p.payload->>'dvt_co_ban',
         coalesce(nullif(p.payload->>'sl_dem', '')::numeric, 0),
         nullif(p.payload->>'hsd_ngay', '')::integer
  from public.v10_bc_upload_stage p
  where p.upload_id = p_upload_id
  order by p.row_no;

  get diagnostics inserted = row_count;
  if inserted <> p_expected then
    raise exception 'Số dòng BC đã ghi không khớp: %/%', inserted, p_expected;
  end if;

  delete from public.v10_bc_upload_stage where upload_id = p_upload_id;
  return inserted;
end;
$function$;

create or replace function public.v10_bc_hsd(p_codes text[])
returns table(ma_sp text,hsd_ngay integer) language sql stable security invoker set search_path = '' as $$
  select b.ma_sp::text, min(b.hsd_ngay)
  from public.bc b
  where (select public.is_admin()) and b.ma_sp = any(p_codes) and b.hsd_ngay is not null
  group by b.ma_sp having count(distinct b.hsd_ngay) = 1;
$$;
revoke all on function public.v10_bc_hsd(text[]) from public, anon;
grant execute on function public.v10_bc_hsd(text[]) to authenticated;
notify pgrst, 'reload schema';
