import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from './supabase';
import { prepareRecapRows, recapRowKey } from './recapData';
import { monthGroups, monthMetrics, monthlyLossRate, splitMonthlyPeriods } from './monthDashboardData';
import './monthDashboard.css';

const formatMoney = new Intl.NumberFormat('vi-VN', {style:'currency',currency:'VND'});
const formatPercent = new Intl.NumberFormat('vi-VN', {style:'percent',minimumFractionDigits:2,maximumFractionDigits:2});
const formatNumber = new Intl.NumberFormat('vi-VN', {maximumFractionDigits:2});
const money = x => x == null ? '—' : formatMoney.format(x);
const percent = x => x == null ? '—' : formatPercent.format(x);
const million = x => x == null ? '—' : formatNumber.format(x/1000000);
const date = value => value.split('-').reverse().join('/');
const expiryLabels = [
 ['over180','Trên 180 ngày'], ['90to180','90–180 ngày'], ['30to89','30–89 ngày'], ['under30','Dưới 30 ngày, gồm đã hết hạn'], ['unknown','Chưa rõ HSD'],
];

function Cards({ labels, values }) {
  return <div className="monthly-cards">
    {labels.map((label, i) => <div key={label}><small>{label}</small><strong>{values[i]}</strong></div>)}
  </div>;
}

function ManagementTable({ title, groups, totals, onSelect }) {
  const sorted = [...groups].sort((a,b) => (a.amount ?? Infinity) - (b.amount ?? Infinity) || a.label.localeCompare(b.label,'vi'));
  const values = row => [row.count, million(row.amount), million(row.revenue), percent(row.ratio), million(row.excess)];
  return <section className="panel dashboard-panel"><h2>{title}</h2>
    <p className="dashboard-caption">Đơn vị triệu đồng. Xếp theo số tiền thất thoát MCH3.</p>
    <div className="tablewrap"><table className="monthly-table">
      <thead><tr>{['Đơn vị','Xếp hạng','SL CH KK','Thất thoát MCH3','Doanh thu','Tỷ lệ','Vượt ĐM'].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{sorted.map((row,i)=><tr key={row.key}><th scope="row"><button className="monthly-link" type="button" onClick={()=>onSelect(row)}>{row.label}</button>{row.gdv&&<small>{row.gdv}</small>}</th>
        <td>{row.amount == null ? '—' : i+1}</td>{values(row).map((v,j)=><td key={j}>{v}</td>)}</tr>)}</tbody>
      <tfoot><tr><th scope="row">Tổng</th><td>—</td>{values(totals).map((v,j)=><td key={j}>{v}</td>)}</tr></tfoot>
    </table></div>
  </section>;
}

function RatioBars({ title, points, reference, selectedMonth }) {
  const scale = Math.max(monthlyLossRate*1.2,...points.map(row=>Math.max(0,-(row.ratio ?? 0))));
  return <section className="panel dashboard-panel monthly-bars"><h2>{title}</h2>
    {reference && <p className="dashboard-caption">Vạch tham chiếu 0,30%. Chiều dài thanh là độ lớn thất thoát.</p>}
    {points.length ? points.map(row=><div className="monthly-point" key={row.key}>
      <span>{row.label}{row.gdv ? ` · ${row.gdv}` : ''}</span>
      <div className="monthly-track" aria-hidden="true">
        {row.ratio != null && <span className={row.key===selectedMonth?'monthly-selected':''} style={{width:`${Math.max(0,-row.ratio)/scale*100}%`}}/>}
        {reference && <i style={{left:`${monthlyLossRate/scale*100}%`}}/>}
      </div>
      <strong>{percent(row.ratio)}</strong>
    </div>) : <p>Chưa có dữ liệu trong phạm vi.</p>}
  </section>;
}

function HorizontalBars({ title, points, format, empty, threshold = 0 }) {
  const maximum = points.reduce((largest, point) => Math.max(largest, point.magnitude ?? 0), threshold * 1.15) || 1;
  return <section className="panel dashboard-panel monthly-chart">
    <h2>{title}</h2>
    {threshold > 0 && <p className="dashboard-caption">Vạch đứt đánh dấu định mức {percent(threshold)}.</p>}
    {points.length ? <ul className="monthly-chart-list" aria-label={title}>
      {points.map(point => <li key={point.key}>
        <div className="monthly-chart-label">
          <div>{point.onSelect
            ? <button type="button" className="monthly-link" onClick={point.onSelect}>{point.label}</button>
            : <span>{point.label}</span>}
            {point.subtitle && <small>{point.subtitle}</small>}
          </div>
          <strong>{format(point.value)}</strong>
        </div>
        <div className="monthly-chart-track" aria-hidden="true">
          {point.magnitude != null && <span className={threshold > 0 && point.magnitude > threshold ? 'monthly-chart-over' : undefined}
            style={{ width: `${100 * point.magnitude / maximum}%` }}/>}
          {threshold > 0 && <i style={{ left: `${100 * threshold / maximum}%` }}/>}
        </div>
      </li>)}
    </ul> : empty && <p>{empty}</p>}
  </section>;
}

export default function MonthDashboard({ syncRevision = 0 }) {
  const [month,setMonth]=useState(()=>new Intl.DateTimeFormat('sv-SE',{year:'numeric',month:'2-digit',timeZone:'Asia/Bangkok'}).format(new Date()));
  const [director,setDirector]=useState('');
  const [manager,setManager]=useState('');
  const [store,setStore]=useState('');
  const [choices,setChoices]=useState({});
  const [frame,setFrame]=useState(null);
  const [detail,setDetail]=useState(null);

  useEffect(()=>{
    let active=true;
    async function load() {
      setFrame(null);
      try {
        const rows=[];
        for(let offset=0;;offset+=500){
          const {data,error}=await supabase.rpc('v10_clkk_recap',{p_month:null}).order('ngay_moi',{ascending:false}).order('ma_ch').range(offset,offset+499);
          if (!active) return;
          if (error) throw error;
          rows.push(...data);
          if(data.length<500)break;
        }
        setFrame({rows:prepareRecapRows(rows)});
      } catch(error) {if(active)setFrame({error:error.message});}
    }
    load();
    return ()=>{active=false;};
  },[syncRevision]);

  const all=frame?.rows;
  const monthRows=(all??[]).filter(row=>row.ngay_moi.startsWith(month)&&month);
  const options=values=>[...new Set(values)].sort((a,b)=>a.localeCompare(b,'vi'));
  const directors=options(monthRows.map(row=>row.gdv));
  const managers=options(monthRows.filter(row=>!director||row.gdv===director).map(row=>row.qlkv));
  const storeOptions=[...new Map(monthRows.filter(row=>(!director||row.gdv===director)&&(!manager||row.qlkv===manager)).map(row=>[row.ma_ch,row.ten_ch])).entries()]
    .sort(([a],[b])=>a.localeCompare(b,'vi'));
  const matchesScope = row => (!director || row.gdv === director) && (!manager || row.qlkv === manager) && (!store || row.ma_ch === store);
  const split = useMemo(() => splitMonthlyPeriods(all ?? [], choices), [all, choices]);
  const resolved = split.resolved.filter(matchesScope);
  const periods = resolved.filter(row => month && row.ngay_moi.startsWith(month));
  const undecided = split.ambiguous.filter(group => month && group.key.startsWith(month) && group.periods.some(matchesScope));
  const unchosen=undecided.filter(row=>!row.chosen).length;
  const m=monthMetrics(periods);
  const hcxlCount=periods.filter(row=>row.complete&&Number(row.hcxl)>0).length;
  const groupsDirector=monthGroups(periods,'gdv');
  const groupsManager=monthGroups(periods,'qlkv');
  const chartGroups=store||manager ? monthGroups(periods,'ma_ch') : director ? groupsManager : groupsDirector;
  const trend=monthGroups(resolved,'month').sort((a,b)=>a.key.localeCompare(b.key)).map(row=>({...row,label:row.label.split('-').reverse().join('/')}));
  const keys=JSON.stringify(periods.map(({ma_ch,ngay_moi,complete})=>({ma_ch,ngay_moi,include_clkk:complete})));

  useEffect(()=>{
    let active=true;
    if(keys==='[]')return;
    supabase.rpc('v10_dashboard_month_detail',{p_periods:JSON.parse(keys)}).then(({data,error})=>{
      if(active)setDetail({keys,data,error:error?.message});
    },error=>{if(active)setDetail({keys,error:error.message});});
    return ()=>{active=false;};
  },[keys,syncRevision]);

  const details=detail?.keys===keys ? detail.data : null;
  const h=details?.hcxl;
  const unknownHcxl=h?.missing>0;
  const detailError=detail?.keys===keys ? detail.error : null;

  return <div className="dashboard-view monthly-view">
    <section className="dashboard-hero">
      <div><h2>Thất thoát kiểm kê theo tháng</h2><p className="dashboard-period-context">Không Fresh · Tháng báo cáo lấy theo ngày D</p></div>
      <Cards labels={['SL CH KK','Thất thoát MCH3','Doanh thu','CLKK / doanh thu','GT vượt định mức']}
        values={[frame?.rows ? `${m.count} CH` : '—',money(m.amount),money(m.revenue),percent(m.ratio),money(m.excess)]}/>
    </section>
    <section className="panel dashboard-panel">
      <h2>Phạm vi báo cáo</h2>
      <div className="recap-filters">
        <label>Tháng báo cáo<input type="month" value={month} onChange={e=>{setMonth(e.target.value);setDirector('');setManager('');setStore('');}}/></label>
        <label>GĐV<select value={director} onChange={e=>{setDirector(e.target.value);setManager('');setStore('');}}><option value="">Tất cả GĐV</option>{directors.map(v=><option key={v}>{v}</option>)}</select></label>
        <label>QLKV<select value={manager} onChange={e=>{setManager(e.target.value);setStore('');}}><option value="">Tất cả QLKV</option>{managers.map(v=><option key={v}>{v}</option>)}</select></label>
        <label>Cửa hàng<select value={store} onChange={e=>setStore(e.target.value)}><option value="">Tất cả cửa hàng</option>{storeOptions.map(([code,name])=><option key={code} value={code}>{code} · {name}</option>)}</select></label>
      </div>
      {!frame&&<p role="status">Đang tải các kỳ kiểm kê…</p>}
      {frame?.error&&<p role="alert">{frame.error}</p>}
      {frame?.rows&&<p className="dashboard-caption">{m.count}/{periods.length} CH đã chọn kỳ có đủ kết quả CLKK. {periods.length-m.count} CH chưa đủ dữ liệu. {unchosen ? `${unchosen} CH có nhiều kỳ đang chờ chọn. ` : ''}SAP theo tháng · Ngày D tạm tính 0 đến khi xác nhận mốc cắt tháng T.</p>}
      {undecided.length>0&&<details open={unchosen>0}><summary>Chọn kỳ tính cho CH có nhiều kỳ trong tháng</summary>
        <div className="recap-filters">{undecided.map(({key,periods,chosen})=><label key={key}>{periods[0].ma_ch} · {periods[0].ten_ch}
          <select value={chosen?recapRowKey(chosen):''} onChange={e=>{const value=e.target.value;setChoices(previous=>({...previous,[key]:value}));}}>
            <option value="">Chưa chọn kỳ</option>{periods.map(row=><option key={recapRowKey(row)} value={recapRowKey(row)}>{date(row.ngay_moi)}</option>)}
          </select></label>)}</div>
      </details>}
    </section>
    {frame?.rows && <>
    <section className="panel dashboard-panel">
      <h2>Số cửa hàng theo định mức</h2>
      <h3>Theo tỷ lệ thất thoát</h3>
      <Cards labels={['Trong ĐM ≤ 0,30%','VĐM > 0,30%','VĐM > 0,50%','VĐM > 0,70%','VĐM > 1,00%']} values={m.ratios}/>
      <p className="dashboard-caption">Đếm lũy kế theo ngưỡng · {m.rateCount}/{m.count} CH có doanh thu dương để tính tỷ lệ.</p>
      <h3>Theo số tiền vượt định mức</h3>
      <Cards labels={['Trong ĐM · 0 ₫','Vượt đến 10 triệu','Trên 10 đến 30 triệu','Trên 30 đến 50 triệu','Trên 50 triệu']} values={m.moneyBands}/>
      <p className="dashboard-caption">Mỗi CH nằm trong một khoảng tiền. Tổng vượt định mức là tổng phần vượt của từng CH.</p>
    </section>
    <section className="panel dashboard-panel">
      <h2>HCXL đổi trả</h2>
      {keys!=='[]'&&!details&&!detailError&&<p role="status">Đang tải chi tiết HCXL và MCH3…</p>}
      {detailError&&<p role="alert">Không tải được chi tiết HCXL và MCH3. {detailError}</p>}
      <Cards labels={['CH tồn đọng / CH KK','Tổng GT HCXL','Đổi trả được','Không đổi trả được','Chưa rõ đổi trả']}
        values={[`${hcxlCount} / ${m.count} CH`,money(h?.total),money(h?.eligible),money(h?.ineligible),money(h?.unknown)]}/>
      {unknownHcxl&&<p className="clkk-warning">Có {h.missing} dòng thiếu thành tiền. Bảng chỉ cộng các giá trị đã có.</p>}
      {h ? <div className="tablewrap"><table className="monthly-table">
        <thead><tr><th scope="col">HSD còn lại tại ngày D</th><th scope="col">Giá trị</th><th scope="col">Tỷ trọng</th></tr></thead>
        <tbody>{expiryLabels.map(([key,label])=><tr key={key}><th scope="row">{label}</th><td>{money(details.expiry[key]??0)}</td><td>{percent(Number(h.total)>0?Number(details.expiry[key]??0)/Number(h.total):null)}</td></tr>)}</tbody>
      </table></div> : (keys === '[]' || details) && <p>Chưa có giá trị HCXL trong phạm vi.</p>}
    </section>
    <div className="dashboard-split">
      <HorizontalBars title="Tỷ lệ thất thoát theo cấp quản lý" format={percent} threshold={monthlyLossRate}
        empty="Chưa có dữ liệu trong phạm vi."
        points={[...chartGroups].sort((a, b) => (a.ratio ?? Infinity) - (b.ratio ?? Infinity)).map(row => ({
          key: row.key, label: row.label, subtitle: row.gdv, value: row.ratio,
          magnitude: row.ratio == null ? null : Math.max(0, -row.ratio),
        }))}/>
      <RatioBars title="Xu hướng tỷ lệ thất thoát theo tháng" points={trend} selectedMonth={month}/>
    </div>
    <ManagementTable title="Kết quả theo GĐV" groups={groupsDirector} totals={m} onSelect={row=>{setDirector(row.label);setManager('');setStore('');}}/>
    <ManagementTable title="Kết quả theo QLKV" groups={groupsManager} totals={m} onSelect={row=>{setDirector(row.gdv);setManager(row.label);setStore('');}}/>
    <section className="panel dashboard-panel">
      <h2>Chi tiết các CH trong báo cáo tháng</h2>
      <div className="tablewrap monthly-mch3"><table className="monthly-table">
        <thead><tr>{['Cửa hàng','Ngày KK','GĐV','QLKV','CLKK','Doanh thu','Tỷ lệ','GT VĐM','HCXL','Trạng thái'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{periods.map(row=><tr key={recapRowKey(row)}>
          <th scope="row">{row.ma_ch}<small>{row.ten_ch}</small></th>
          <td>{date(row.ngay_moi)}</td><td>{row.gdv}</td><td>{row.qlkv}</td>
          <td>{money(row.clkk)}</td><td>{money(row.doanh_thu)}</td><td>{percent(row.ratio)}</td>
          <td>{money(monthMetrics([row]).excess)}</td><td>{money(row.hcxl)}</td>
          <td>{row.complete ? 'Đủ dữ liệu' : row.tinh_trang ?? 'Thiếu dữ liệu'}</td>
        </tr>)}</tbody>
      </table></div>
      {!periods.length && <p>Chưa có kỳ được đưa vào báo cáo trong phạm vi này.</p>}
    </section>
    <div className="dashboard-split">
      <HorizontalBars title="Top 10 CH vượt định mức" format={money}
        empty="Chưa ghi nhận CH vượt định mức trong phạm vi đủ dữ liệu."
        points={m.top.map((row, index) => ({
          key: recapRowKey(row), label: `${index + 1}. ${row.ma_ch} · ${row.ten_ch}`,
          value: row.over, magnitude: row.over,
          onSelect: () => { setDirector(row.gdv); setManager(row.qlkv); setStore(row.ma_ch); },
        }))}/>
      <HorizontalBars title="Thất thoát theo nhóm MCH3" format={money}
        empty={(keys === '[]' || details) ? 'Chưa có nhóm MCH3 âm từ các kỳ đủ dữ liệu.' : null}
        points={(details?.mch3 ?? []).map(row => ({
          key: JSON.stringify([row.mch2, row.mch3]), label: row.mch3, subtitle: row.mch2,
          value: row.amount, magnitude: Math.abs(row.amount),
        }))}/>
    </div>
    </>}
  </div>;
}
