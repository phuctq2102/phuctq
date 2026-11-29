import React, { useEffect, useMemo, useState } from 'react';
import { analyzePostInventory, readPostInventory } from './postInventory';
import './postInventory.css';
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
  const max = Math.max(1,...groups.map(group=>group.value));
  return <section className="panel dashboard-panel">
    <h2>{title}</h2>
    {groups.length ? <ul className="post-stock-risks">{groups.map(group=><li key={group.label}>
      <div><button type="button" className="post-stock-group" aria-pressed={selected===group.label} onClick={()=>onSelect(group.label)}>{group.label}</button><strong>{show(group.count)} dòng · {group.priced ? show(group.value,vnd) : 'Thiếu giá'}</strong></div>
      {group.priced > 0 && <div className="post-stock-bar" aria-hidden="true"><span style={{width:`${100*group.value/max}%`}}/></div>}
      {group.priced < group.count && <small>{show(group.count-group.priced)} dòng chưa định giá</small>}
    </li>)}</ul> : <p className="dashboard-caption">Không có hàng còn tồn trong phạm vi lọc.</p>}
  </section>;
}

export default function PostInventoryDashboard({ userId }) {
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
            .select('ma_sp,ten_sp,nhom_vat_tu,dvt_co_ban,sl_so,sl_dem,gt_chenh_lech')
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
  const assignedStore = sourceStore.trim().toUpperCase();
  const countFile = useMemo(() => dscl?.rows?.length ? {rows:dscl.rows.map(row=>({
    store:assignedStore,sku:String(row.ma_sp).trim(),name:row.ten_sp,group:row.nhom_vat_tu,unit:String(row.dvt_co_ban??'').trim(),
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
  const [filter,setFilter] = useState('all');
  const [groupFilter,setGroupFilter] = useState(null);
  const [page,setPage] = useState(0);
  const rows = useMemo(()=>countFile
    ? analyzePostInventory(countFile.rows,prices?.rows ?? [],assignedStore ? historyFile?.rows ?? [] : [],asOf,bc?.file===countFile ? bc.shelfLife : undefined)
    : [],[countFile,prices,assignedStore,historyFile,asOf,bc]);
  const scope = rows.filter(row=>!store || row.store===store);
  const query = search.trim().toLowerCase();
  const listed = scope.filter(row=>(filter==='all' || (filter==='cost' && row.value==null) ||
      (filter==='risk' && (row.hsdRisk || row.movementRisk)) || (filter==='missing' && row.needsData))
    && `${row.sku} ${row.name} ${row.group}`.toLowerCase().includes(query))
    .sort((a,b)=>(b.value ?? -Infinity)-(a.value ?? -Infinity) || a.sku.localeCompare(b.sku));
  const matched = listed.filter(row=>row.hasHistory).length;
  const priceMatches = rows.filter(row=>row.source==='File đơn giá').length;
  const storeHistoryCount = assignedStore ? (historyFile?.rows ?? []).filter(row=>row.store===assignedStore).length : 0;
  const values = listed.filter(row=>row.value!=null);
  const risks = listed.filter(row=>row.hsdRisk || row.movementRisk);
  const inStock = listed.filter(row=>row.qty>0);
  const hsdLabel = row => row.hsdStatus === 'Chưa khớp Sale_GR'
    ? (!assignedStore ? 'Chưa chọn CH' : !historyFile ? 'Chưa có Sale_GR tháng này' : !storeHistoryCount ? 'Sale_GR thiếu CH' : row.hsdStatus)
    : row.hsdStatus;
  const inventoryLabel = row => !assignedStore ? 'Chưa chọn CH'
    : !historyFile ? 'Chưa có Sale_GR tháng này' : !storeHistoryCount ? 'Sale_GR thiếu CH' : row.inventoryStatus;
  const hsdGroups = summarizeGroups(inStock, hsdLabel);
  const movementGroups = summarizeGroups(inStock, inventoryLabel);
  const detailRows = groupFilter ? inStock.filter(row=>
    (groupFilter.type==='hsd' ? hsdLabel(row) : inventoryLabel(row))===groupFilter.label) : listed;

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
      hsdLabel(row), inventoryLabel(row),
    ].map((value,index)=>formatted && index===7 && value===9999 ? '9.999 ngày' : value);
  }

  function exportDetails(format) {
    setExportError('');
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
        filename:`Ton-kho-sau-kiem-ke_${assignedStore || 'DSCL'}_${asOf || 'chua-chon-ngay'}`,
        scope:[`Cửa hàng ${assignedStore || 'chưa chọn'} · Ngày phân tích ${asOf?.split('-').reverse().join('/') || 'chưa chọn'}`,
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

  return <div className="dashboard-view post-stock">
    <section className="panel dashboard-panel">
      <h2>Nguồn dữ liệu</h2>
      <p className="dashboard-caption">DSCL lấy từ Danh sách mã hàng: {dscl?.error ? dscl.error : !dscl ? 'Đang đọc…' : `${show(dscl.rows.length)} dòng`}.</p>
      <div className="recap-filters">
      <label>Ngày phân tích<input type="date" value={asOf} disabled={busy} onChange={e=>{setAsOf(e.target.value);setPage(0);setGroupFilter(null);}}/></label>
      {inputs.map(([key,label])=><label key={key}>{label}
        <input type="file" accept=".xlsx,.xls" disabled={busy || (key==='history' ? !monthKey || historyLoading : pricesLoading)} onChange={e=>load(e,key)}/>
        {(key==='history' ? historyFile : prices) && <small>{(key==='history' ? historyFile : prices).name}</small>}
      </label>)}
      <label>CH của DSCL<input list="post-stock-history-stores" value={sourceStore} placeholder="Nhập mã CH" maxLength={12}
        onChange={e=>{setSourceStore(e.target.value);setStore('');setPage(0);setGroupFilter(null);}}/></label>
      <datalist id="post-stock-history-stores">{historyStores.map(key=><option key={key} value={key}/>)}</datalist>
      </div>
      {pricesLoading && <p role="status">Đang lấy file đơn giá dùng chung…</p>}
      {pricesError && <p role="alert">Không đọc được đơn giá dùng chung. {pricesError}</p>}
      {historyLoading && <p role="status">Đang lấy Sale_GR của tháng {historyMonth}…</p>}
      {historyFile && <p className="dashboard-caption">{historyFile.shared ? 'Sale_GR dùng chung' : 'Sale_GR trên trình duyệt này'} · tháng {historyMonth} · {show(historyFile.rows.length)} dòng.</p>}
      {historyFile && assignedStore && !storeHistoryCount &&
        <p className="warning" role="status">Sale_GR tháng {historyMonth} chưa có CH {assignedStore}. Hãy tải file Sale_GR có lịch sử của CH này để lấy ngày bán và ngày nhập gần nhất.</p>}
      {historyError && <p role="alert">{historyError}</p>}
      {!prices && !pricesLoading && !pricesError && <p className="warning" role="status">Chưa có file Đơn giá dùng chung. Chọn file Excel có cột Article và Đơn giá ở trên.</p>}
      {prices && countFile && <p className="dashboard-caption">File Đơn giá khớp {show(priceMatches)}/{show(rows.length)} dòng DSCL theo Article.</p>}
      <p className="dashboard-caption">Đơn giá ghép theo mã hàng. Khi thiếu giá, V10 thử lấy giá trị chênh lệch chia lượng chênh lệch từ DSCL. Nếu vẫn thiếu, dùng đơn giá 0. Nhập CH của DSCL để ghép lịch sử bán và nhập.</p>
      <p className="dashboard-caption">Đơn giá dùng chung cho các cửa hàng. Sale_GR dùng chung theo tháng phân tích. HSD lấy từ BC theo mã hàng, mặc định 9.999 ngày nếu thiếu.</p>
      {countFile && bc?.file!==countFile && <p role="status">Đang tra HSD trong BC…</p>}
      {bc?.file===countFile && bc?.error && <p role="alert">Không đọc được HSD từ BC. {bc.error}</p>}
      {busy && <p role="status">Đang đọc Excel…</p>}{error && <p role="alert">{error}</p>}
    </section>
    {!!rows.length && <>
      <section className="panel dashboard-panel">
        <h2>Tồn kho đã chốt</h2>
        <div className="recap-filters">
          <label>Cửa hàng<select value={store} onChange={e=>{setStore(e.target.value);setPage(0);setGroupFilter(null);}}><option value="">Tất cả</option>{[...new Set(rows.map(r=>r.store).filter(Boolean))].sort().map(key=><option key={key}>{key}</option>)}</select></label>
          <label>Mã hoặc tên hàng<input type="search" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);setGroupFilter(null);}}/></label>
          <label>Trạng thái<select value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);setGroupFilter(null);}}><option value="all">Tất cả</option><option value="cost">Thiếu giá trị tồn</option><option value="risk">Có cờ rủi ro</option><option value="missing">Thiếu dữ liệu</option></select></label>
        </div>
        <p className="dashboard-caption">Theo bộ lọc hiện tại · Sale_GR khớp {show(matched)}/{show(listed.length)} dòng · Có HSD từ BC: {show(listed.filter(row=>row.hasBcLife).length)} dòng · Thiếu căn cứ: {show(listed.filter(row=>row.needsData).length)} dòng.</p>
        <div className="post-stock-kpis">
          {[
            ['GT tồn chốt đã định giá', values.length ? show(values.reduce((sum,row)=>sum+row.value,0),vnd):'—'],
            ['Mã/CH có tồn dương',show(listed.filter(row=>row.qty>0).length)],
            ['Mã/CH chưa có giá trị tồn',show(listed.length-values.length)],
            ['Dòng có cảnh báo',show(risks.length)],
            ['GT tồn có cảnh báo', risks.some(row=>row.value!=null) ? show(risks.reduce((sum,row)=>sum+(row.value??0),0),vnd) : '—'],
          ].map(([label,value])=><div key={label}><small>{label}</small><strong>{value}</strong></div>)}
        </div>
        <p className="dashboard-caption">SL chốt lấy từ cột Số lượng được đếm. Giá trị tồn chốt = SL đã đếm × đơn giá.</p>
      </section>
      <div className="dashboard-split">
        <RiskGroups title="Tình trạng HSD" groups={hsdGroups} selected={groupFilter?.type==='hsd' ? groupFilter.label : null} onSelect={label=>toggleGroup('hsd',label)}/>
        <RiskGroups title="Phân loại rủi ro tồn kho" groups={movementGroups} selected={groupFilter?.type==='inventory' ? groupFilter.label : null} onSelect={label=>toggleGroup('inventory',label)}/>
      </div>
      <section className="panel dashboard-panel">
        <div className="dashboard-section-heading">
          <h2>Chi tiết tồn sau kiểm kê</h2>
          <div className="dashboard-controls">
            <button type="button" disabled={!detailRows.length} onClick={()=>exportDetails('excel')}>Xuất Excel</button>
            <button type="button" className="outline" disabled={!detailRows.length} onClick={()=>exportDetails('html')}>Tải HTML</button>
            <button type="button" className="outline" disabled={!detailRows.length} onClick={()=>exportDetails('print')}>In / Lưu PDF</button>
          </div>
        </div>
        {exportError && <p role="alert">{exportError}</p>}
        {groupFilter && <div className="dashboard-section-heading">
          <p className="dashboard-caption">Đang xem {groupFilter.label}</p>
          <button type="button" className="outline small" onClick={()=>{setGroupFilter(null);setPage(0);}}>Bỏ lọc nhóm</button>
        </div>}
        <div className="tablewrap"><table className="post-stock-table"><thead><tr>{columns.map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{detailRows.slice(page*30,page*30+30).map(row=><tr key={row.key}>
            <th scope="row">{row.sku} · {row.name}<small>{row.store} · {row.unit} · {row.group}</small></th>
            {detailCells(row,true)
              .map((value,index)=><td key={columns[index+1]} data-label={columns[index+1]}>{value}</td>)}
          </tr>)}</tbody></table></div>
        <div className="recap-pagination"><span>{show(detailRows.length)} dòng</span><div>
          <button type="button" disabled={!page} onClick={()=>setPage(page-1)}>Trước</button>{' '}
          <button type="button" disabled={(page+1)*30>=detailRows.length} onClick={()=>setPage(page+1)}>Sau</button>
        </div></div>
      </section>
    </>}
  </div>;
}
