import React, { useEffect, useMemo, useRef, useState } from 'react';
import { analyzePostInventory, readPostInventory } from './postInventory';
import './postInventory.css';
import { fillSnapshotTable, saveDashboardSnapshot } from './dashboardSnapshot';
import { exportPostInventory } from './postInventoryExport';
import { supabase } from './supabase';
import { monthlySaleHistory, readSharedSaleHistory, saveSharedSaleHistory, readSharedUnitPrices, saveSharedUnitPrices } from './postInventoryHistory';

const decimal = new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2});
const vnd = new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND'});
const unitPrice = new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND',maximumFractionDigits:2});
const pct = new Intl.NumberFormat('vi-VN',{style:'percent',maximumFractionDigits:1});
const show = (value, format=decimal) => value == null ? '—' : format.format(value);
const historyDate = (day,elapsed) => {
  if (day == null) return '—';
  const date = new Date(day * 86400000).toISOString().slice(0,10).split('-').reverse().join('/');
  return <>{date}<small>{elapsed == null ? 'Sau ngày phân tích' : `${show(elapsed)} ngày trước`}</small></>;
};
const inputs = [['prices','Đơn giá (Article | Đơn giá)'],['history','Sale_GR đầu tháng (tùy chọn)']];
const columns = ['Mã và tên hàng','Tồn sổ DSCL','SL chốt','Đơn giá','GT tồn chốt','Nguồn giá','Bán gần nhất','Nhập gần nhất','HSD từ BC','% HSD đã dùng','Ngày hết hạn ước tính','Trạng thái HSD','Rủi ro tồn kho'];

function summarizeGroups(rows, status) {
  const groups = new Map();
  for (const row of rows) {
    const label = status(row);
    const group = groups.get(label) ?? {label,count:0,value:0,priced:0};
    group.count++;
    if (row.value!=null) {group.value+=row.value;group.priced++;}
    groups.set(label,group);
  }
  return [...groups.values()].sort((a,b)=>b.value-a.value || b.count-a.count);
}

function RiskGroups({ title, groups, selected, onSelect }) {
  return <section className="panel dashboard-panel stock-card">
    <div className="stock-heading"><h2>{title}</h2><span>Giá trị tồn chốt</span></div>
    <div className="stock-tiles">{groups.map(group=>
      <button type="button" data-snapshot-content key={group.label} className="stock-tile" aria-pressed={selected===group.label} onClick={()=>onSelect(group.label)}>
        <span>{group.label}</span><strong>{show(group.value,vnd)}</strong>
      </button>)}</div>
    {!groups.length && <p className="dashboard-caption">Không có hàng còn tồn trong phạm vi lọc.</p>}
  </section>;
}

function expiryMonths(rows, asOf, firstOffset, expired) {
  const [year, month] = asOf.split('-').map(Number);
  if (!year || !month) return [];
  const months = Array.from({length:6}, (_, index) => {
    const key = new Date(Date.UTC(year,month-1+firstOffset+index,1)).toISOString().slice(0,7);
    return {key, label:key.slice(5)+'/'+key.slice(0,4), value:0};
  });
  const byMonth = new Map(months.map(month=>[month.key,month]));
  for (const row of rows) {
    if (!row.expiryDate || (row.expiryDate<=asOf)!==expired) continue;
    const month = byMonth.get(row.expiryDate.slice(0,7));
    if (!month) continue;
    month.value += row.value ?? 0;
  }
  return months;
}

function ExpiryChart({title, tone, months, max, selected, onSelect}) {
  return <div className={`stock-chart stock-chart--${tone}`}>
    <h3>{title}</h3>
    <div className="stock-chart-months">{months.map(month=><button type="button" data-snapshot-content key={month.key}
      aria-pressed={selected===month.key} onClick={()=>onSelect(month.key)}>
      <span className="stock-plot"><strong>{show(month.value,vnd)}</strong>
        <span className="stock-column" style={{height:`${140*month.value/max}px`}}/></span>
      <span>{month.label}</span>
    </button>)}</div>
  </div>;
}

export default function PostInventoryDashboard({ userId }) {
  const reportRef = useRef(null);
  const [tableHsd,setTableHsd] = useState('');
  const [tableRisk,setTableRisk] = useState('');
  const [prices,setPrices] = useState(null);
  const [pricesLoading,setPricesLoading] = useState(true);
  const [pricesError,setPricesError] = useState('');
  const [exportError,setExportError] = useState('');
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [bc,setBc] = useState(null);
  const [dscl,setDscl] = useState(null);
  const [sourceStore,setSourceStore] = useState('');
  const [history,setHistory] = useState(null);
  const [historyError,setHistoryError] = useState('');
  const [historyLoading,setHistoryLoading] = useState(false);
  const [asOf,setAsOf] = useState(()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date()));
  const historyMonth = asOf.slice(0,7);
  const monthKey = historyMonth ? `${userId}|${historyMonth}` : '';
  useEffect(() => {
    let active = true;
    async function readDscl() {
      try {
        const rows = [];
        for (let offset=0;;offset+=500) {
          const {data,error} = await supabase.from('dscl')
            .select('ma_ch,ma_sp,ten_sp,nhom_vat_tu,dvt_co_ban,sl_so,sl_dem,gt_chenh_lech')
            .order('id').range(offset,offset+499);
          if (!active) return;
          if (error) throw error;
          rows.push(...data);
          if (data.length<500) break;
        }
        setDscl({rows});
      } catch (error) {
        if (active) setDscl({error:error.message});
      }
    }
    readDscl();
    return () => {active=false;};
  },[]);
  useEffect(() => {
    let active = true;
    setHistoryError('');
    setHistoryLoading(Boolean(historyMonth));
    async function loadMonth() {
      try {
        const shared = await readSharedSaleHistory(supabase, historyMonth);
        if (!active) return;
        const file = shared
          ? {name:`Sale_GR · ${historyMonth}`,rows:await readPostInventory(shared,'history'),shared:true}
          : await monthlySaleHistory(monthKey);
        if (active) setHistory({key:monthKey,file});
      } catch (error) {
        if (active) {
          setHistory({key:monthKey,file:null});
          setHistoryError(error?.message || 'Không đọc được Sale_GR của tháng đã chọn.');
        }
      } finally {
        if (active) setHistoryLoading(false);
      }
    }
    if (historyMonth) loadMonth();
    return () => {active=false;};
  },[monthKey,historyMonth]);
  useEffect(() => {
    let active = true;
    async function loadPrices() {
      try {
        const file = await readSharedUnitPrices(supabase);
        const rows = file ? await readPostInventory(file,'prices') : [];
        if (active && file) setPrices({name:'Đơn giá dùng chung',rows});
      } catch (error) {
        if (active) setPricesError(error.message || 'Không đọc được file đơn giá.');
      } finally {
        if (active) setPricesLoading(false);
      }
    }
    loadPrices();
    return () => {active=false;};
  },[]);
  const historyFile = history?.key===monthKey ? history.file : null;
  const historyStores = [...new Set((historyFile?.rows ?? []).map(row=>row.store))].sort();
  const dsclStores = [...new Set((dscl?.rows ?? []).map(row=>String(row.ma_ch ?? '').trim().toUpperCase()).filter(Boolean))].sort();
  const assignedStore = dsclStores.length === 1 ? dsclStores[0] : dsclStores.length ? '' : sourceStore.trim().toUpperCase();
  const countFile = useMemo(() => dscl?.rows?.length ? {rows:dscl.rows.map(row=>({
    store:String(row.ma_ch ?? '').trim().toUpperCase() || assignedStore,sku:String(row.ma_sp).trim(),name:row.ten_sp,group:row.nhom_vat_tu,unit:String(row.dvt_co_ban??'').trim(),
    book:row.sl_so,qty:row.sl_dem,deltaValue:row.gt_chenh_lech,
  }))} : null,[dscl,assignedStore]);
  useEffect(() => {
    if (!countFile) return;
    let active = true;
    async function loadShelfLife() {
      try {
        const codes = [...new Set(countFile.rows.map(row => row.sku))];
        const shelfLife = new Map();
        for (let offset=0;offset<codes.length;offset+=500) {
          const {data,error} = await supabase.rpc('v10_bc_hsd',{p_codes:codes.slice(offset,offset+500)});
          if (!active) return;
          if (error) throw error;
          for (const row of data) shelfLife.set(row.ma_sp,row.hsd_ngay);
        }
        setBc({file:countFile,shelfLife});
      } catch (error) {
        if (active) setBc({file:countFile,error:error.message});
      }
    }
    loadShelfLife();
    return () => {active=false;};
  },[countFile]);
  const [store,setStore] = useState('');
  const [search,setSearch] = useState('');
  const [groupFilter,setGroupFilter] = useState(null);
  const [hsdFilter,setHsdFilter] = useState('');
  const [riskFilter,setRiskFilter] = useState('');
  const [expanded,setExpanded] = useState(false);
  const [page,setPage] = useState(0);
  const rows = useMemo(()=>countFile
    ? analyzePostInventory(countFile.rows,prices?.rows ?? [],historyFile?.rows ?? [],asOf,bc?.file===countFile ? bc.shelfLife : undefined)
    : [],[countFile,prices,assignedStore,historyFile,asOf,bc]);
  const scope = rows.filter(row=>!store || row.store===store);
  const query = search.trim().toLowerCase();
  const listed = scope.filter(row=>`${row.sku} ${row.name} ${row.group}`.toLowerCase().includes(query))
    .sort((a,b)=>(b.value ?? -Infinity)-(a.value ?? -Infinity) || a.sku.localeCompare(b.sku));
  const priceMatches = rows.filter(row=>row.source==='File đơn giá').length;
  const missingStoreHistory = assignedStore && !historyStores.includes(assignedStore);
  const inStock = listed.filter(row=>row.qty>0);
  const hsdLabel = row => row.hsdStatus === 'Chưa khớp Sale_GR'
    ? (!row.store ? 'Chưa xác định CH' : !historyFile ? 'Chưa có Sale_GR tháng này' : !historyStores.includes(row.store) ? 'Sale_GR thiếu CH' : row.hsdStatus)
    : row.hsdStatus;
  const inventoryLabel = row => !row.store ? 'Chưa xác định CH'
    : !historyFile ? 'Chưa có Sale_GR tháng này' : !historyStores.includes(row.store) ? 'Sale_GR thiếu CH' : row.inventoryStatus;
  const hsdGroup = row => row.receiptDays == null ? 'Thiếu dữ liệu nhập hàng'
    : row.usage >= 1 ? 'Hết HSD ước tính'
    : row.usage >= .70 ? 'Cận hạn ≥ 70%'
    : row.usage >= .50 ? 'Cận hạn 50%–dưới 70%'
    : row.life === 9999 ? 'Bình thường' : 'Cận hạn dưới 50%';
  const movementGroup = row => row.noSale ? 'Không phát sinh GD bán' : inventoryLabel(row);
  const hsdOptions = summarizeGroups(inStock, hsdGroup).map(group=>group.label);
  const riskOptions = summarizeGroups(inStock, movementGroup).map(group=>group.label);
  const filteredStock = inStock.filter(row=>(!hsdFilter || hsdGroup(row)===hsdFilter)
    && (!riskFilter || movementGroup(row)===riskFilter));
  const hsdGroups = summarizeGroups(filteredStock, hsdGroup);
  const movementGroups = summarizeGroups(filteredStock, movementGroup);
  const expiredMonths = expiryMonths(filteredStock, asOf, -5, true);
  const upcomingMonths = expiryMonths(filteredStock, asOf, 1, false);
  const chartMax = Math.max(1,...[...expiredMonths,...upcomingMonths].map(month=>month.value));
  const groupRows = groupFilter ? filteredStock.filter(row=>{
    if (groupFilter.type==='hsd') return hsdGroup(row)===groupFilter.label;
    if (groupFilter.type==='inventory') return movementGroup(row)===groupFilter.label;
    return row.expiryDate?.startsWith(groupFilter.label) && (row.expiryDate<=asOf)===(groupFilter.type==='expired');
  }) : filteredStock;
  const tableHsdOptions = [...new Set(groupRows.map(hsdLabel))].sort();
  const tableRiskOptions = [...new Set(groupRows.map(movementGroup))].sort();
  const activeHsd = tableHsdOptions.includes(tableHsd) ? tableHsd : '';
  const activeRisk = tableRiskOptions.includes(tableRisk) ? tableRisk : '';
  const detailRows = groupRows.filter(row=>(!activeHsd || hsdLabel(row)===activeHsd)
    && (!activeRisk || movementGroup(row)===activeRisk));

  function toggleGroup(type,label) {
    setGroupFilter(previous=>previous?.type===type && previous.label===label ? null : {type,label});
    setPage(0);
  }

  function detailCells(row, formatted) {
    const dateText = day => day == null ? null : new Date(day*86400000).toISOString().slice(0,10).split('-').reverse().join('/');
    const displayDate = (day, elapsed) => formatted ? historyDate(day,elapsed) : dateText(day);
    const note = (label, reason) => formatted ? <>{label}<small>{reason}</small></> : `${label} · ${reason}`;
    return [
      formatted ? show(row.book) : row.book,
      formatted ? show(row.qty) : row.qty,
      formatted ? show(row.price,unitPrice) : row.price,
      formatted ? show(row.value,vnd) : row.value,
      row.source,
      row.noSale ? note('Không phát sinh GD bán',row.hasHistory ? 'Last Sale Date trống hoặc No Sale' : 'Chưa khớp Sale_GR') : displayDate(row.saleDay,row.saleDays),
      row.noReceipt ? note('Không phát sinh NK',row.hasHistory ? 'Last GR Date trống' : 'Chưa khớp Sale_GR') : displayDate(row.receiptDay,row.receiptDays),
      row.life, row.noReceipt ? 'Không phát sinh NK' : row.usage == null ? (formatted ? '—' : null) : show(row.usage,pct),
      row.expiryDate?.split('-').reverse().join('/')
        ?? (row.noReceipt ? 'Không phát sinh NK' : row.receiptDays == null ? 'Thiếu ngày nhập hợp lệ' : '—'),
      hsdLabel(row), movementGroup(row),
    ].map((value,index)=>formatted && index===7 && value===9999 ? '9.999 ngày' : value);
  }

  function exportDetails(format) {
    setExportError('');
    if (format==='html') {
      try {
        const scope = [store || assignedStore || 'Tất cả cửa hàng', asOf, hsdFilter, riskFilter, groupFilter?.label, activeHsd, activeRisk, search.trim()].filter(Boolean).join(' · ');
        saveDashboardSnapshot(reportRef.current, '', false, {
          scope, title:'Tồn kho sau kiểm kê', filename:`Ton-kho-sau-kiem-ke_${store || assignedStore || 'DSCL'}_${asOf}.html`,
        }, { postStock:true, prepare(clone) {
          const body = clone.querySelector('[data-stock-detail] tbody');
          fillSnapshotTable(body, detailRows.map(row=>{
            if (!expanded) return [row.sku,row.name,row.unit,show(row.qty),show(row.value,vnd),hsdLabel(row),movementGroup(row),row.expiryDate?.split('-').reverse().join('/')];
            const cells = detailCells(row,false);
            cells[2]=show(row.price,unitPrice);
            cells[3]=show(row.value,vnd);
            return [`${row.sku} · ${row.name} · ${row.store} · ${row.unit}`,...cells];
          }));
        } });
      } catch (error) { setExportError(error.message); }
      return;
    }
    const groups = [
      ['Tình trạng HSD','HSD',hsdLabel],
      ['Phân loại rủi ro tồn kho','Rủi ro',inventoryLabel],
    ];
    const numeric = format==='excel';
    const money = value => numeric ? value : show(value,vnd);
    const total = detailRows.filter(row=>row.value!=null);
    try {
      exportPostInventory({
        title:'Báo cáo tồn kho sau kiểm kê',
        filename:`Ton-kho-sau-kiem-ke_${store || assignedStore || 'DSCL'}_${asOf || 'chua-chon-ngay'}`,
        scope:[`Cửa hàng ${store || assignedStore || 'tất cả'} · Ngày phân tích ${asOf?.split('-').reverse().join('/') || 'chưa chọn'}`,
          `${show(detailRows.length)} dòng${groupFilter ? ` · ${groupFilter.label}` : ''}${query ? ` · Tìm ${search.trim()}` : ''}`,
          `GT đã định giá ${total.length ? show(total.reduce((sum,row)=>sum+row.value,0),vnd) : '—'} · ${show(detailRows.length-total.length)} dòng chưa định giá`],
        summary:groups.map(([title,sheet,label])=>({title,sheet,headers:['Nhóm','Dòng còn tồn','GT đã định giá','Dòng chưa định giá'],
          rows:summarizeGroups(detailRows.filter(row=>row.qty>0),label).map(group=>[group.label,group.count,group.priced ? money(group.value) : null,group.count-group.priced])})),
        columns:['Mã hàng','Tên hàng','CH','ĐVT',...columns.slice(1)],
        details:detailRows.map(row=>{
          const cells=detailCells(row,false);
          if (!numeric) {cells[2]=show(row.price,unitPrice);cells[3]=show(row.value,vnd);}
          return [row.sku,row.name,row.store,row.unit,...cells];
        }),
      },format);
    } catch(error) {
      setExportError(error.message);
    }
  }

  async function load(event,kind) {
    const file=event.target.files[0];
    event.target.value='';
    if (!file) return;
    setBusy(true);setError('');
    try {
      const next=await readPostInventory(file,kind);
      const imported = {name:file.name,rows:next};
      if (kind==='history') {
        await saveSharedSaleHistory(supabase,historyMonth,file);
        setHistoryError('');
        setHistory({key:monthKey,file:{...imported,shared:true}});
      } else {
        await saveSharedUnitPrices(supabase,file);
        setPrices(imported);
        setPricesError('');
      }
      setStore('');setPage(0);setGroupFilter(null);
    } catch (err) {setError(`${file.name} · ${err.message}`);}
    finally {setBusy(false);}
  }

  return <div className="dashboard-view post-stock" ref={reportRef}>
    <header className="stock-hero">
      <h2>Tồn kho sau kiểm kê</h2>
      <p>{store || assignedStore ? `Cửa hàng ${store || assignedStore}` : 'Tất cả cửa hàng'} · Ngày phân tích {asOf.split('-').reverse().join('/') || '—'}</p>
    </header>
    <details className="panel dashboard-panel stock-source">
      <summary>Nguồn dữ liệu</summary>
      <p className="dashboard-caption">DSCL lấy từ Danh sách mã hàng: {dscl?.error ? dscl.error : !dscl ? 'Đang đọc…' : `${show(dscl.rows.length)} dòng`}.</p>
      <div className="recap-filters" data-snapshot-hide>
      <label>Ngày phân tích<input type="date" value={asOf} disabled={busy} onChange={e=>{setAsOf(e.target.value);setPage(0);setGroupFilter(null);}}/></label>
      {inputs.map(([key,label])=><label key={key}>{label}
        <input type="file" accept=".xlsx,.xls" disabled={busy || (key==='history' ? !monthKey || historyLoading : pricesLoading)} onChange={e=>load(e,key)}/>
        {(key==='history' ? historyFile : prices) && <small>{(key==='history' ? historyFile : prices).name}</small>}
      </label>)}
      {!!dscl?.rows?.length && !dsclStores.length && <label>CH của DSCL cũ<input list="post-stock-history-stores" value={sourceStore} placeholder="Nhập mã CH" maxLength={12}
        onChange={e=>{setSourceStore(e.target.value);setStore('');setPage(0);setGroupFilter(null);}}/></label>}
      <datalist id="post-stock-history-stores">{historyStores.map(key=><option key={key} value={key}/>)}</datalist>
      </div>
      {pricesLoading && <p role="status">Đang lấy file đơn giá dùng chung…</p>}
      {pricesError && <p role="alert">Không đọc được đơn giá dùng chung. {pricesError}</p>}
      {historyLoading && <p role="status">Đang lấy Sale_GR của tháng {historyMonth}…</p>}
      {historyFile && <p className="dashboard-caption">{historyFile.shared ? 'Sale_GR dùng chung' : 'Sale_GR trên trình duyệt này'} · tháng {historyMonth} · {show(historyFile.rows.length)} dòng.</p>}
      {historyFile && missingStoreHistory &&
        <p className="warning" role="status">Sale_GR tháng {historyMonth} chưa có CH {assignedStore}. Hãy tải file Sale_GR có lịch sử của CH này để lấy ngày bán và ngày nhập gần nhất.</p>}
      {historyError && <p role="alert">{historyError}</p>}
      {!prices && !pricesLoading && !pricesError && <p className="warning" role="status">Chưa có file Đơn giá dùng chung. Chọn file Excel có cột Article và Đơn giá ở trên.</p>}
      {prices && countFile && <p className="dashboard-caption">File Đơn giá khớp {show(priceMatches)}/{show(rows.length)} dòng DSCL theo Article.</p>}
      <p className="dashboard-caption">Đơn giá ghép theo mã hàng. Khi thiếu giá, V10 thử lấy giá trị chênh lệch chia lượng chênh lệch từ DSCL. Nếu vẫn thiếu, dùng đơn giá 0. V10 ghép lịch sử bán và nhập theo mã CH trong DSCL.</p>
      <p className="dashboard-caption">Đơn giá dùng chung cho các cửa hàng. Sale_GR dùng chung theo tháng phân tích. HSD lấy từ BC theo mã hàng, mặc định 9.999 ngày nếu thiếu.</p>
      {countFile && bc?.file!==countFile && <p role="status">Đang tra HSD trong BC…</p>}
      {bc?.file===countFile && bc?.error && <p role="alert">Không đọc được HSD từ BC. {bc.error}</p>}
      {busy && <p role="status">Đang đọc Excel…</p>}{error && <p role="alert">{error}</p>}
    </details>
    {!!rows.length && <>
      <div data-snapshot-hide className={`stock-filters${dsclStores.length>1 ? " stock-filters--stores" : ""}`}>
        {dsclStores.length>1 && <select aria-label="Cửa hàng" value={store} onChange={e=>{setStore(e.target.value);setHsdFilter('');setRiskFilter('');setPage(0);setGroupFilter(null);}}>
          <option value="">{assignedStore ? `Cửa hàng ${assignedStore}` : 'Tất cả cửa hàng'}</option>
          {dsclStores.map(key=><option key={key} value={key}>Cửa hàng {key}</option>)}
        </select>}
        <select aria-label="Trạng thái HSD" value={hsdFilter} onChange={e=>{setHsdFilter(e.target.value);setPage(0);setGroupFilter(null);}}>
          <option value="">Trạng thái HSD</option>{hsdOptions.map(label=><option key={label}>{label}</option>)}
        </select>
        <select aria-label="Rủi ro tồn kho" value={riskFilter} onChange={e=>{setRiskFilter(e.target.value);setPage(0);setGroupFilter(null);}}>
          <option value="">Rủi ro tồn kho</option>{riskOptions.map(label=><option key={label}>{label}</option>)}
        </select>
        <input aria-label="Tìm mã hoặc tên hàng" placeholder="Tìm mã hoặc tên hàng" type="search" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);setGroupFilter(null);}}/>
      </div>
      <RiskGroups title="Tình trạng HSD" groups={hsdGroups} selected={groupFilter?.type==='hsd' ? groupFilter.label : null} onSelect={label=>toggleGroup('hsd',label)}/>
      <RiskGroups title="Tình trạng tồn kho" groups={movementGroups} selected={groupFilter?.type==='inventory' ? groupFilter.label : null} onSelect={label=>toggleGroup('inventory',label)}/>
      <section className="panel dashboard-panel stock-card">
        <div className="stock-heading"><h2>Biểu đồ cận hạn HSD</h2><span>Tổng giá trị tồn theo tháng</span></div>
        <div className="stock-charts">
          <ExpiryChart title="Đã hết HSD · 6 tháng gần nhất" tone="expired" months={expiredMonths} max={chartMax} selected={groupFilter?.type==='expired' ? groupFilter.label : null} onSelect={key=>toggleGroup('expired',key)}/>
          <ExpiryChart title="Dự kiến hết HSD · 6 tháng tiếp theo" tone="upcoming" months={upcomingMonths} max={chartMax} selected={groupFilter?.type==='upcoming' ? groupFilter.label : null} onSelect={key=>toggleGroup('upcoming',key)}/>
        </div>
        <small data-snapshot-hide>Chọn tháng để xem mã hàng và ngày hết hạn ước tính.</small>
      </section>
      <section className="panel dashboard-panel" data-stock-detail>
        <div className="dashboard-section-heading">
          <h2>Chi tiết mã hàng còn tồn</h2>
          <div className="dashboard-controls">
            <button type="button" className="outline" aria-pressed={expanded} onClick={()=>setExpanded(!expanded)}>{expanded ? 'Xem gọn' : 'Xem đủ cột'}</button>
            <button type="button" disabled={!detailRows.length} onClick={()=>exportDetails('excel')}>Xuất Excel</button>
            <button type="button" className="outline" onClick={()=>exportDetails('html')}>Tải HTML</button>
            <button type="button" className="outline" disabled={!detailRows.length} onClick={()=>exportDetails('print')}>In / Lưu PDF</button>
          </div>
        </div>
        {exportError && <p role="alert">{exportError}</p>}
        {groupFilter && <div className="dashboard-section-heading">
          <p className="dashboard-caption">Đang xem {groupFilter.label}</p>
          <button type="button" className="outline small" onClick={()=>{setGroupFilter(null);setPage(0);}}>Bỏ lọc nhóm</button>
        </div>}
        <div className="recap-filters" data-detail-filters>
          <label>Tình trạng HSD<select value={activeHsd} onChange={e=>{setTableHsd(e.target.value);setPage(0);}}>
            <option value="">Tất cả tình trạng HSD</option>{tableHsdOptions.map(label=><option key={label}>{label}</option>)}
          </select></label>
          <label>Rủi ro tồn kho<select value={activeRisk} onChange={e=>{setTableRisk(e.target.value);setPage(0);}}>
            <option value="">Tất cả rủi ro tồn kho</option>{tableRiskOptions.map(label=><option key={label}>{label}</option>)}
          </select></label>
        </div>
        {!expanded && <div className="tablewrap"><table className="stock-compact"><thead><tr>{['Mã hàng','Tên hàng','ĐVT','SL chốt','GT tồn chốt','Tình trạng HSD','Rủi ro tồn kho','Hết hạn ước tính'].map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{detailRows.slice(page*30,page*30+30).map(row=><tr key={row.key}>
            <th scope="row">{row.sku}</th><td>{row.name}</td><td>{row.unit}</td><td>{show(row.qty)}</td><td><strong>{show(row.value,vnd)}</strong></td>
            <td>{hsdLabel(row)}</td><td>{movementGroup(row)}</td><td>{row.expiryDate?.split('-').reverse().join('/') || '—'}</td>
          </tr>)}</tbody></table></div>}
        {expanded && <div className="tablewrap"><table className="post-stock-table"><thead><tr>{columns.map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{detailRows.slice(page*30,page*30+30).map(row=><tr key={row.key}>
            <th scope="row">{row.sku} · {row.name}<small>{row.store} · {row.unit} · {row.group}</small></th>
            {detailCells(row,true)
              .map((value,index)=><td key={columns[index+1]} data-label={columns[index+1]}>{value}</td>)}
          </tr>)}</tbody></table></div>}
        <div className="recap-pagination"><span>{show(detailRows.length)} dòng</span><div>
          <button type="button" disabled={!page} onClick={()=>setPage(page-1)}>Trước</button>{' '}
          <button type="button" disabled={(page+1)*30>=detailRows.length} onClick={()=>setPage(page+1)}>Sau</button>
        </div></div>
      </section>
    </>}
  </div>;
}
