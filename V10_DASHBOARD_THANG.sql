create or replace function public.v10_dashboard_month_detail(p_periods jsonb)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with keys as (
    select k.ma_ch,k.ngay_moi,bool_or(k.include_clkk) as include_clkk
    from jsonb_to_recordset(p_periods) as k(ma_ch text,ngay_moi date,include_clkk boolean)
    where (select public.is_admin())
    group by k.ma_ch,k.ngay_moi
  ), by_store_mch3 as (
    select k.ma_ch,g.mch2,g.mch3,
      sum(least(g.cl_goc,0)) as negative,
      sum(greatest(g.cl_goc,0)) as positive,
      sum(g.cl_goc) as net,
      sum(g.cl_mch3) as amount,
      sum(g.doanh_thu) as revenue
    from keys k
    cross join lateral public.v10_clkk_mch3(k.ma_ch,k.ngay_moi) g
    where k.include_clkk and g.fresh = false
    group by k.ma_ch,g.mch2,g.mch3
  ), by_mch3 as (
    select mch2,mch3,sum(negative) as negative,sum(positive) as positive,
      sum(net) as net,sum(amount) as amount,
      sum(amount) / nullif(sum(revenue),0) as ratio,
      sum(least(amount + revenue * 0.003, 0)) filter (where revenue > 0) as excess,
      count(*) as stores_checked,
      count(*) filter (where revenue > 0 and amount < -revenue * 0.003) as stores_over
    from by_store_mch3
    group by mch2,mch3
  ), handling as (
    select r.thanh_tien,r.doi_tra,
      case when pg_input_is_valid(r.hsd,'date') then r.hsd::date - k.ngay_moi end as days
    from keys k
    join public.v10_clkk_hcxl h using (ma_ch,ngay_moi)
    cross join lateral jsonb_to_recordset(h.dong) as r(thanh_tien numeric,doi_tra boolean,hsd text)
  ), expiry as (
    select case when days is null then 'unknown'
      when days > 180 then 'over180'
      when days >= 90 then '90to180'
      when days >= 30 then '30to89'
      else 'under30' end as bucket, sum(thanh_tien) as amount
    from handling group by 1
  )
  select jsonb_build_object(
    'mch3', coalesce((select jsonb_agg(m order by m.amount,m.mch3,m.mch2) from by_mch3 m),'[]'::jsonb),
    'hcxl', (select case when count(*) = 0 then null else jsonb_build_object(
      'total',sum(thanh_tien), 'eligible',coalesce(sum(thanh_tien) filter(where doi_tra is true),0),
      'ineligible',coalesce(sum(thanh_tien) filter(where doi_tra is false),0),
      'unknown',coalesce(sum(thanh_tien) filter(where doi_tra is null),0),
      'missing',count(*) filter(where thanh_tien is null)
    ) end from handling),
    'expiry', coalesce((select jsonb_object_agg(e.bucket,e.amount) from expiry e),'{}'::jsonb)
  );
$$;
revoke all on function public.v10_dashboard_month_detail(jsonb) from public, anon;
grant execute on function public.v10_dashboard_month_detail(jsonb) to authenticated;
notify pgrst, 'reload schema';
