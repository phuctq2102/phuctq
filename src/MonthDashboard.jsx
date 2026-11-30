import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Download, Package, Printer, ScanLine, Store, TrendingDown, Wallet, Percent, CircleAlert } from 'lucide-react';
import { supabase } from './supabase';
import { prepareRecapRows, recapRowKey } from './recapData';
import { monthGroups, monthMetrics, monthlyLossRate, splitMonthlyPeriods } from './monthDashboardData';
import './monthDashboard.css';
import { saveDashboardSnapshot } from './dashboardSnapshot';

const formatMoney = new Intl.NumberFormat('vi-VN', {style:'currency',currency:'VND'});
const formatPercent = new Intl.NumberFormat('vi-VN', {style:'percent',minimumFractionDigits:2,maximumFractionDigits:2});
const formatNumber = new Intl.NumberFormat('vi-VN', {maximumFractionDigits:2});
const money = x => x == null ? '—' : formatMoney.format(x);
const percent = x => x == null ? '—' : formatPercent.format(x);
const million = x => x == null ? '—' : formatNumber.format(x/1000000);
const mch3Columns = ['Lệch âm', 'Lệch dương', 'Netoff', 'GT MCH3', 'Tỷ lệ MCH3', 'GT VĐM MCH3', 'CH VĐM', 'CH KK'];
const date = value => value.split('-').reverse().join('/');
const expiryLabels = [
 ['over180','Trên 180 ngày'], ['90to180','90–180 ngày'], ['30to89','30–89 ngày'], ['under30','Dưới 30 ngày, gồm đã hết hạn'], ['unknown','Chưa rõ HSD'],
];

function Cards({ labels, values, icons, tones, metrics }) {
  return <div className="monthly-cards">
    {labels.map((label, i) => {
      const Icon = icons?.[i];
      return <div key={label} data-tone={tones?.[i]} data-metric={metrics?.[i]}>
        <small>{Icon && <Icon size={15} aria-hidden="true"/>}{label}</small>
        <strong>{values[i]}</strong>
      </div>;
    })}
  </div>;
}

function ManagementTable({ title, groups, totals, onSelect }) {
  const sorted = [...groups].sort((a,b) => (a.amount ?? Infinity) - (b.amount ?? Infinity) || a.label.localeCompare(b.label,'vi'));
  const values = row => [row.count, million(row.amount), million(row.revenue), percent(row.ratio), million(row.excess)];
  return <section className="panel dashboard-panel"><h2>{title}</h2>
    <p className="dashboard-caption">Đơn vị triệu đồng. Xếp theo số tiền thất thoát MCH3.</p>
    <div className="tablewrap"><table className="monthly-table monthly-management-table">
      <thead><tr>{['STT','Đơn vị','SL CH KK','Thất thoát MCH3','Doanh thu','Tỷ lệ','Vượt ĐM'].map(label=><th scope="col" key={label}>{label}</th>)}</tr></thead>
      <tbody>{sorted.map((row,i)=><tr key={row.key}><td>{i+1}</td><th scope="row"><button className="monthly-link" type="button" onClick={()=>onSelect(row)}>{row.label}</button>{row.gdv&&<small>{row.gdv}</small>}</th>
        {values(row).map((v,j)=><td key={j} className={j === 4 ? 'dashboard-excess' : undefined}>{v}</td>)}</tr>)}</tbody>
      <tfoot><tr><th scope="row" colSpan={2}>Tổng</th>{values(totals).map((v,j)=><td key={j} className={j === 4 ? 'dashboard-excess' : undefined}>{v}</td>)}</tr></tfoot>
    </table></div>
  </section>;
}

function managementPoints(groups, onSelect) {
  return groups.filter(row => row.amount < 0)
    .sort((a,b) => a.amount - b.amount || a.label.localeCompare(b.label,'vi'))
    .slice(0,10)
    .map(row => ({
      key: row.key, label: row.label, subtitle: row.gdv, value: row.amount,
      magnitude: -row.amount, onSelect: () => onSelect(row),
    }));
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
  const [exportError,setExportError]=useState('');
  const reportRef=useRef(null);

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

  const showDirector = !director && !manager && !store;
  const showManager = !manager && !store;
  const mch3Rows = details?.mch3 ?? [];
  const selectDirector = row => { setDirector(row.label); setManager(''); setStore(''); };
  const selectManager = row => { setDirector(row.gdv); setManager(row.label); setStore(''); };

  function exportMonth(print) {
    setExportError('');
    const monthLabel = month.split('-').reverse().join('/');
    const scope = [`Tháng ${monthLabel}`, director || 'Tất cả GĐV', manager, store].filter(Boolean).join(' · ');
    const filename = ['Bao-cao-kiem-ke', month, director, manager, store].filter(Boolean).join('_').replace(/[<>:"/\\|?*]/g,'-');
    try {
      saveDashboardSnapshot(reportRef.current, '', print, { scope, title: `Báo cáo kiểm kê · ${scope}`, filename: `${filename}.html` });
    } catch (error) {
      setExportError(error.message);
    }
  }

  const headingScope = [director, manager, store].filter(Boolean).join(' · ') || 'Tất cả cửa hàng';
  const ratioOver = m.ratio != null && -m.ratio > monthlyLossRate;
  const canExport = Boolean(periods.length && details && !detailError);
  return <div className="dashboard-view monthly-view" ref={reportRef}>
    <section className="dashboard-hero">
      <div className="monthly-hero-heading">
        <div>
          <p className="monthly-period"><CalendarDays size={15} aria-hidden="true"/> {month ? `Tháng ${month.split('-').reverse().join('/')}` : 'Chọn tháng báo cáo'}</p>
          <h2>Thất thoát kiểm kê theo tháng</h2>
          <p className="dashboard-period-context">{headingScope} · Không Fresh</p>
        </div>
        {m.ratio != null && <span className="monthly-rate-status" data-tone={ratioOver ? 'loss' : 'good'}>
          {ratioOver ? 'Tỷ lệ vượt định mức' : 'Tỷ lệ trong định mức'} {percent(monthlyLossRate)}
        </span>}
      </div>
      <Cards labels={['Cửa hàng đã kiểm kê','Thất thoát MCH3','Doanh thu','CLKK / doanh thu','GT vượt định mức']}
        icons={[Store,TrendingDown,Wallet,Percent,CircleAlert]}
        metrics={['stores','variance','revenue','ratio','excess']}
        values={[frame?.rows ? `${m.count} CH` : '—',money(m.amount),money(m.revenue),percent(m.ratio),money(m.excess)]}/>
    </section>
    <section className="panel dashboard-panel">
      <div data-snapshot-hide className="monthly-report-actions">
        <h2><ScanLine size={18} aria-hidden="true"/> Phạm vi báo cáo</h2>
        <div>
          <button type="button" disabled={!canExport} onClick={() => exportMonth(false)}><Download size={16} aria-hidden="true"/> Tải bản sao HTML</button>
          <button type="button" disabled={!canExport} onClick={() => exportMonth(true)}><Printer size={16} aria-hidden="true"/> In / Lưu PDF</button>
        </div>
      </div>
      {exportError && <p role="alert" data-snapshot-hide>{exportError}</p>}
      <div className="recap-filters" data-snapshot-hide>
        <label>Tháng báo cáo<input type="month" value={month} onChange={e=>{setMonth(e.target.value);setDirector('');setManager('');setStore('');}}/></label>
        <label>GĐV<select value={director} onChange={e=>{setDirector(e.target.value);setManager('');setStore('');}}><option value="">Tất cả GĐV</option>{directors.map(v=><option key={v}>{v}</option>)}</select></label>
        <label>QLKV<select value={manager} onChange={e=>{setManager(e.target.value);setStore('');}}><option value="">Tất cả QLKV</option>{managers.map(v=><option key={v}>{v}</option>)}</select></label>
        <label>Cửa hàng<select value={store} onChange={e=>setStore(e.target.value)}><option value="">Tất cả cửa hàng</option>{storeOptions.map(([code,name])=><option key={code} value={code}>{code} · {name}</option>)}</select></label>
      </div>
      {!frame&&<p role="status">Đang tải các kỳ kiểm kê…</p>}
      {frame?.error&&<p role="alert">{frame.error}</p>}
      {frame?.rows&&<p className="dashboard-caption">{m.count}/{periods.length} CH đã chọn kỳ có đủ kết quả CLKK. {periods.length-m.count} CH chưa đủ dữ liệu. {unchosen ? `${unchosen} CH có nhiều kỳ đang chờ chọn. ` : ''}SAP theo tháng · Ngày D tạm tính 0 đến khi xác nhận mốc cắt tháng T.</p>}
      {undecided.length>0&&<details data-snapshot-hide open={unchosen>0}><summary>Chọn kỳ tính cho CH có nhiều kỳ trong tháng</summary>
        <div className="recap-filters">{undecided.map(({key,periods,chosen})=><label key={key}>{periods[0].ma_ch} · {periods[0].ten_ch}
          <select value={chosen?recapRowKey(chosen):''} onChange={e=>{const value=e.target.value;setChoices(previous=>({...previous,[key]:value}));}}>
            <option value="">Chưa chọn kỳ</option>{periods.map(row=><option key={recapRowKey(row)} value={recapRowKey(row)}>{date(row.ngay_moi)}</option>)}
          </select></label>)}</div>
      </details>}
    </section>
    {frame?.rows && <>
    {!store && <section className="panel dashboard-panel">
      <h2>Số cửa hàng theo định mức</h2>
      <h3>Theo tỷ lệ thất thoát</h3>
      <Cards labels={['Trong ĐM ≤ 0,30%','> 0,30% đến 0,50%','> 0,50% đến 0,70%','> 0,70% đến 1,00%','VĐM > 1,00%']} values={m.ratios} tones={['good','watch','warning','danger','critical']}/>
      <p className="dashboard-caption">Mỗi CH thuộc một khoảng · {m.rateCount}/{m.count} CH có doanh thu dương để tính tỷ lệ.</p>
      <h3>Theo số tiền vượt định mức</h3>
      <Cards labels={['Trong ĐM · 0 ₫','Vượt đến 10 triệu','Trên 10 đến 30 triệu','Trên 30 đến 50 triệu','Trên 50 triệu']} values={m.moneyBands} tones={['good','watch','warning','danger','critical']}/>
      <p className="dashboard-caption">Mỗi CH nằm trong một khoảng tiền. Tổng vượt định mức là tổng phần vượt của từng CH.</p>
    </section>}
    <section className="panel dashboard-panel">
      <h2><Package size={18} aria-hidden="true"/> HCXL đổi trả</h2>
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
    {!store && <HorizontalBars title="Tỷ lệ thất thoát theo cấp quản lý" format={percent} threshold={monthlyLossRate}
        empty="Chưa có dữ liệu trong phạm vi."
        points={[...chartGroups].sort((a, b) => (a.ratio ?? Infinity) - (b.ratio ?? Infinity)).map(row => ({
          key: row.key, label: row.label, subtitle: row.gdv, value: row.ratio,
          magnitude: row.ratio == null ? null : Math.max(0, -row.ratio),
        }))}/>}
    <div className={store ? undefined : "dashboard-split"}>
      <HorizontalBars title="Top 10 MCH3 thất thoát" format={money}
        empty={(keys === '[]' || details) ? 'Chưa có nhóm MCH3 âm từ các kỳ đủ dữ liệu.' : null}
        points={mch3Rows.filter(row => row.amount < 0).slice(0,10).map(row => ({
          key: JSON.stringify([row.mch2, row.mch3]), label: row.mch3, subtitle: row.mch2,
          value: row.amount, magnitude: Math.abs(row.amount),
        }))}/>
      {showDirector && <HorizontalBars title="Top 10 GĐV thất thoát" format={money} points={managementPoints(groupsDirector, selectDirector)}
        empty="Chưa ghi nhận GĐV có thất thoát."/>}
      {showDirector && <HorizontalBars title="Top 10 QLKV thất thoát" format={money} points={managementPoints(groupsManager, selectManager)}
        empty="Chưa ghi nhận QLKV có thất thoát."/>}
      {!store && <HorizontalBars title="Top 10 CH vượt định mức" format={money}
        empty="Chưa ghi nhận CH vượt định mức trong phạm vi đủ dữ liệu."
        points={m.top.map((row, index) => ({
          key: recapRowKey(row), label: `${index + 1}. ${row.ma_ch} · ${row.ten_ch}`,
          value: row.over, magnitude: row.over,
          onSelect: () => { setDirector(row.gdv); setManager(row.qlkv); setStore(row.ma_ch); },
        }))}/>}
    </div>
    <section className="panel dashboard-panel">
      <h2>Chi tiết thất thoát theo MCH3</h2>
      <p className="dashboard-caption">Không Fresh · CH KK là số cửa hàng có kết quả cho nhóm. CH VĐM đếm theo định mức 0,30% trên doanh thu nhóm của từng cửa hàng.</p>
      {mch3Rows.length ? <div className="tablewrap monthly-mch3"><table className="monthly-table monthly-category-table" aria-label="Chi tiết MCH3">
        <thead><tr><th scope="col">STT</th><th scope="col">Ngành hàng</th>
          {mch3Columns.map(label=><th key={label} scope="col">{label}</th>)}
        </tr></thead>
        <tbody>{mch3Rows.map((row,index)=>{
          const figures = [row.negative,row.positive,row.net,row.amount,row.ratio,row.excess,row.stores_over,row.stores_checked];
          return <tr key={JSON.stringify([row.mch2,row.mch3])}>
            <td className="monthly-row-number">{index+1}</td><th scope="row">{row.mch3}<small>{row.mch2}</small></th>
            {figures.map((value,column)=><td key={mch3Columns[column]} data-label={mch3Columns[column]}
              className={column === 5 || column === 6 ? 'dashboard-excess' : column < 5 && value < 0 ? 'monthly-loss' : undefined}>
              {column === 4 ? percent(value) : column >= 6 ? value ?? '—' : money(value)}
            </td>)}
          </tr>;
        })}</tbody>
      </table></div> : (keys === '[]' || details) && <p>Chưa có nhóm MCH3 từ các kỳ đủ dữ liệu.</p>}
    </section>
    {showDirector && <ManagementTable title="Kết quả theo GĐV" groups={groupsDirector} totals={m} onSelect={selectDirector}/>}
    {showManager && <ManagementTable title="Kết quả theo QLKV" groups={groupsManager} totals={m} onSelect={selectManager}/>}
    <section className="panel dashboard-panel">
      <h2>Chi tiết các CH trong báo cáo tháng</h2>
      <div className="tablewrap monthly-mch3"><table className="monthly-table">
        <thead><tr>{['STT','Cửa hàng','Ngày KK','GĐV','QLKV','CLKK','Doanh thu','Tỷ lệ','GT VĐM','HCXL','Trạng thái'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{periods.map((row,index)=><tr key={recapRowKey(row)}>
          <td>{index+1}</td>
          <th scope="row">{row.ma_ch}<small>{row.ten_ch}</small></th>
          <td>{date(row.ngay_moi)}</td><td>{row.gdv}</td><td>{row.qlkv}</td>
          <td>{money(row.clkk)}</td><td>{money(row.doanh_thu)}</td><td>{percent(row.ratio)}</td>
          <td className="dashboard-excess">{money(monthMetrics([row]).excess)}</td><td>{money(row.hcxl)}</td>
          <td>{row.complete ? 'Đủ dữ liệu' : row.tinh_trang ?? 'Thiếu dữ liệu'}</td>
        </tr>)}</tbody>
      </table></div>
      {!periods.length && <p>Chưa có kỳ được đưa vào báo cáo trong phạm vi này.</p>}
    </section>
    </>}
  </div>;
}
