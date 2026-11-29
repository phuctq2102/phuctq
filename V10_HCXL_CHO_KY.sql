-- Ngày dành riêng cho HCXL chờ ghép. Báo cáo chỉ đọc HCXL theo ngày trong lịch.
create function public.v10_hcxl_match_pending()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  with candidates as (
    select p.ma_ch,min(l.ngay_moi) as ngay_moi
    from public.v10_clkk_hcxl p
    join public.v10_clkk_lich l using (ma_ch)
    where p.ngay_moi = date '0001-01-01'
    group by p.ma_ch
    having count(*) = 1
  )
  insert into public.v10_clkk_hcxl(ma_ch,ngay_moi,dong)
    select c.ma_ch,c.ngay_moi,p.dong
    from candidates c join public.v10_clkk_hcxl p using (ma_ch)
    where p.ngay_moi = date '0001-01-01'
    on conflict (ma_ch,ngay_moi) do nothing;
  return null;
end;
$$;

create trigger v10_hcxl_match_after_schedule
after insert or update on public.v10_clkk_lich
for each statement execute function public.v10_hcxl_match_pending();

create function public.v10_hcxl_clear_pending()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.is_admin() is distinct from true then return null; end if;
  delete from public.v10_clkk_hcxl
  where ma_ch=new.ma_ch and ngay_moi=date '0001-01-01';
  return null;
end;
$$;

revoke all on function public.v10_hcxl_clear_pending() from public, anon, authenticated;

create trigger v10_hcxl_clear_after_assign
after insert or update on public.v10_clkk_hcxl
for each row when (new.ngay_moi <> date '0001-01-01')
execute function public.v10_hcxl_clear_pending();

create or replace function public.v10_clkk_folder_write(p_kind text, p_rows jsonb, p_reset_at timestamptz, p_modified_at timestamptz)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_reset timestamptz;
begin
  if auth.uid() is null or public.is_admin() is distinct from true then
    raise exception 'Chỉ Admin mới được đồng bộ thư mục';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(915102);
  select reset_at into current_reset from public.v10_clkk_folder_state where id;
  if p_reset_at is distinct from current_reset or p_modified_at is null or p_modified_at <= current_reset then
    raise exception 'Đã Reset từ phiên khác. File cũ không được đồng bộ.';
  end if;

  case p_kind
    when 'schedule' then
      insert into public.v10_clkk_lich(ma_ch,ngay_moi,ngay_cu,thong_tin)
      select ma_ch,ngay_moi,ngay_cu,thong_tin
      from jsonb_to_recordset(p_rows) as r(ma_ch text,ngay_moi date,ngay_cu date,thong_tin jsonb)
      on conflict (ma_ch,ngay_moi) do update set ngay_cu=excluded.ngay_cu,thong_tin=excluded.thong_tin;
    when 'sap' then
      insert into public.v10_clkk_sap(ma_ch,thang,dong)
      select ma_ch,thang,dong from jsonb_to_recordset(p_rows) as r(ma_ch text,thang date,dong jsonb)
      on conflict (ma_ch,thang) do update set dong=excluded.dong;
    when 'staff' then
      insert into public.v10_clkk_nhan_su(ma_ch,mnv,ten_nv)
      select ma_ch,mnv,ten_nv from jsonb_to_recordset(p_rows) as r(ma_ch text,mnv text,ten_nv text)
      on conflict (ma_ch,mnv) do update set ten_nv=excluded.ten_nv;
    when 'hcxl_pending' then
      insert into public.v10_clkk_hcxl(ma_ch,ngay_moi,dong)
      select r.ma_ch,coalesce(period.ngay_moi,date '0001-01-01'),r.dong
      from jsonb_to_recordset(p_rows) as r(ma_ch text,dong jsonb)
      left join lateral (
        select min(l.ngay_moi) as ngay_moi from public.v10_clkk_lich l
        where l.ma_ch=r.ma_ch having count(*)=1
      ) period on true
      on conflict (ma_ch,ngay_moi) do update set dong=excluded.dong;
    when 'hcxl' then
      if exists (
        select 1 from jsonb_to_recordset(p_rows) as r(ma_ch text,ngay_moi date)
        where not exists (select 1 from public.v10_clkk_lich l where l.ma_ch=r.ma_ch and l.ngay_moi=r.ngay_moi)
        or 1 <> (select count(*) from public.v10_clkk_lich l where l.ma_ch=r.ma_ch)
      ) then
        raise exception 'Lịch HCXL đã thay đổi. App sẽ đối chiếu lại ở lượt tiếp theo.';
      end if;
      insert into public.v10_clkk_hcxl(ma_ch,ngay_moi,dong)
      select ma_ch,ngay_moi,dong from jsonb_to_recordset(p_rows) as r(ma_ch text,ngay_moi date,dong jsonb)
      on conflict (ma_ch,ngay_moi) do update set dong=excluded.dong;
    else raise exception 'Loại dữ liệu đồng bộ không hợp lệ';
  end case;
end;
$$;

notify pgrst, 'reload schema';
