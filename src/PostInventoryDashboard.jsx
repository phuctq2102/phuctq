import React, { useEffect, useMemo, useState } from 'react';
import { analyzePostInventory, readPostInventory } from './postInventory';
import './postInventory.css';
import { supabase } from './supabase';
import { monthlySaleHistory, readSharedSaleHistory, saveSharedSaleHistory } from './postInventoryHistory';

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
const inputs = [['stock','Tồn kho SAP ngày D'],['history','Sale_GR đầu tháng (tùy chọn)']];
const columns = ['Mã và tên hàng','Tồn sổ DSCL','SL chốt','Đơn giá','GT tồn chốt','Nguồn giá','Bán gần nhất','Nhập gần nhất','HSD từ BC','% HSD đã dùng','Ngày hết hạn ước tính','Trạng thái HSD','Rủi ro tồn kho','Kiểm tra'];

function summarizeGroups(rows, status) {
  const groups = new Map();
  for (const row of rows) {
    const label = row[status];
    const group = groups.get(label) ?? {label,count:0,value:0,priced:0};
    group.count++;
    if (row.value!=null) {group.value+=row.value;group.priced++;}
    groups.set(label,group);
  }
  return [...groups.values()].sort((a,b)=>b.value-a.value || b.count-a.count);
}

function RiskGroups({ title, groups }) {
  const max = Math.max(1,...groups.map(group=>group.value));
  return <section className="panel dashboard-panel">
    <h2>{title}</h2>
    {groups.length ? <ul className="post-stock-risks">{groups.map(group=><li key={group.label}>
      <div><span>{group.label}</span><strong>{show(group.count)} dòng · {group.priced ? show(group.value,vnd) : 'Thiếu giá'}</strong></div>
      {group.priced > 0 && <div className="post-stock-bar" aria-hidden="true"><span style={{width:`${100*group.value/max}%`}}/></div>}
      {group.priced < group.count && <small>{show(group.count-group.priced)} dòng chưa định giá</small>}
    </li>)}</ul> : <p className="dashboard-caption">Chưa ghi nhận cảnh báo trong dữ liệu đủ căn cứ.</p>}
  </section>;
}

export default function PostInventoryDashboard({ userId }) {
  const [files,setFiles] = useState({});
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
  const historyFile = history?.key===monthKey ? history.file : null;
  const stockStores = [...new Set((files.stock?.rows ?? []).map(row=>row.store))].sort();
  const assignedStore = sourceStore;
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
  const [page,setPage] = useState(0);
  const rows = useMemo(()=>countFile
    ? analyzePostInventory(countFile.rows,assignedStore ? files.stock?.rows ?? [] : [],assignedStore ? historyFile?.rows ?? [] : [],asOf,bc?.file===countFile ? bc.shelfLife : undefined)
    : [],[countFile,files.stock,assignedStore,historyFile,asOf,bc]);
  const scope = rows.filter(row=>!store || row.store===store);
  const query = search.trim().toLowerCase();
  const listed = scope.filter(row=>(filter==='all' || (filter==='cost' && row.value==null) ||
      (filter==='risk' && (row.hsdRisk || row.movementRisk)) || (filter==='missing' && row.needsData))
    && `${row.sku} ${row.name} ${row.group}`.toLowerCase().includes(query))
    .sort((a,b)=>(b.value ?? -Infinity)-(a.value ?? -Infinity) || a.sku.localeCompare(b.sku));
  const matched = listed.filter(row=>row.hasHistory).length;
  const values = listed.filter(row=>row.value!=null);
  const risks = listed.filter(row=>row.hsdRisk || row.movementRisk);
  const hsdGroups = summarizeGroups(risks.filter(row=>row.hsdRisk), 'hsdStatus');
  const movementGroups = summarizeGroups(risks.filter(row=>row.movementRisk), 'inventoryStatus');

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
        setFiles(previous=>({...previous,stock:imported}));
        setSourceStore('');
      }
      setStore('');setPage(0);
    } catch (err) {setError(`${file.name} · ${err.message}`);}
    finally {setBusy(false);}
  }

  return <div className="dashboard-view post-stock">
    <section className="panel dashboard-panel">
      <h2>Nguồn dữ liệu</h2>
      <p className="dashboard-caption">DSCL lấy từ Danh sách mã hàng: {dscl?.error ? dscl.error : !dscl ? 'Đang đọc…' : `${show(dscl.rows.length)} dòng`}.</p>
      <div className="recap-filters">
      <label>Ngày phân tích<input type="date" value={asOf} disabled={busy} onChange={e=>{setAsOf(e.target.value);setPage(0);}}/></label>
      {inputs.map(([key,label])=><label key={key}>{label}
        <input type="file" accept=".xlsx,.xls" disabled={busy || (key==='history' && (!monthKey || historyLoading))} onChange={e=>load(e,key)}/>
        {(key==='history' ? historyFile : files.stock) && <small>{(key==='history' ? historyFile : files.stock).name}</small>}
      </label>)}
      {stockStores.length>0 && <label>Cửa hàng của DSCL<select value={sourceStore} onChange={e=>{setSourceStore(e.target.value);setStore('');setPage(0);}}>
        <option value="">Chọn CH</option>{stockStores.map(key=><option key={key}>{key}</option>)}
      </select></label>}
      </div>
      {stockStores.length>0 && !assignedStore && <p className="dashboard-caption">Chọn CH của DSCL để ghép với tồn kho ngày D.</p>}
      {historyLoading && <p role="status">Đang lấy Sale_GR của tháng {historyMonth}…</p>}
      {historyFile && <p className="dashboard-caption">{historyFile.shared ? 'Sale_GR dùng chung' : 'Sale_GR trên trình duyệt này'} · tháng {historyMonth} · {show(historyFile.rows.length)} dòng.</p>}
      {historyError && <p role="alert">{historyError}</p>}
      {!files.stock && <p className="dashboard-caption">Bảng đang hiển thị SL chốt từ DSCL. Chọn file Tồn kho SAP để định giá và chọn cửa hàng để đối chiếu Sale_GR.</p>}
      <p className="dashboard-caption">Giá ưu tiên theo Tồn kho SAP. Khi thiếu giá SAP, V10 lấy giá trị chênh lệch chia lượng chênh lệch của cùng mã trong DSCL nếu suy ra được đơn giá dương.</p>
      <p className="dashboard-caption">File lịch sử nhận cả Store, Article, Last GR Date, Last Sale Date / Last Sales Date và tên cột tương ứng bằng tiếng Việt. HSD lấy từ BC theo mã sản phẩm. Sale_GR được lưu dùng chung theo tháng của ngày phân tích. File tồn ngày D dùng trong phiên đang mở.</p>
      {countFile && bc?.file!==countFile && <p role="status">Đang tra HSD trong BC…</p>}
      {bc?.file===countFile && bc?.error && <p role="alert">Không đọc được HSD từ BC. {bc.error}</p>}
      {busy && <p role="status">Đang đọc Excel…</p>}{error && <p role="alert">{error}</p>}
    </section>
    {!!rows.length && <>
      <section className="panel dashboard-panel">
        <h2>Tồn kho đã chốt</h2>
        <div className="recap-filters">
          <label>Cửa hàng<select value={store} onChange={e=>{setStore(e.target.value);setPage(0);}}><option value="">Tất cả</option>{[...new Set(rows.map(r=>r.store).filter(Boolean))].sort().map(key=><option key={key}>{key}</option>)}</select></label>
          <label>Mã hoặc tên hàng<input type="search" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/></label>
          <label>Trạng thái<select value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}}><option value="all">Tất cả</option><option value="cost">Thiếu giá trị tồn</option><option value="risk">Có cờ rủi ro</option><option value="missing">Thiếu dữ liệu</option></select></label>
        </div>
        <p className="dashboard-caption">Theo bộ lọc hiện tại · Sale_GR khớp {show(matched)}/{show(listed.length)} dòng · Có HSD từ BC: {show(listed.filter(row=>row.life!=null).length)} dòng · Thiếu căn cứ: {show(listed.filter(row=>row.needsData).length)} dòng.</p>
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
        <RiskGroups title="Giá trị theo nhóm HSD" groups={hsdGroups}/>
        <RiskGroups title="Giá trị theo rủi ro tồn kho" groups={movementGroups}/>
      </div>
      <section className="panel dashboard-panel">
        <h2>Chi tiết tồn sau kiểm kê</h2>
        <div className="tablewrap"><table className="post-stock-table"><thead><tr>{columns.map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{listed.slice(page*30,page*30+30).map(row=><tr key={row.key}>
            <th scope="row">{row.sku} · {row.name}<small>{row.store} · {row.unit} · {row.group}</small></th>
            {[show(row.book),show(row.qty),show(row.price,unitPrice),show(row.value,vnd),row.source,row.noSale ? 'No Sale' : historyDate(row.saleDay,row.saleDays),historyDate(row.receiptDay,row.receiptDays),row.life===9999 ? 'Không áp dụng' : show(row.life),show(row.usage,pct),row.expiryDate?.split('-').reverse().join('/') ?? '—',row.hsdStatus === 'Chưa khớp Sale_GR' && !assignedStore ? 'Chưa chọn CH' : row.hsdStatus === 'Chưa khớp Sale_GR' && !historyFile ? (historyLoading ? 'Đang tải Sale_GR' : 'Chưa có Sale_GR tháng này') : row.hsdStatus,
              !assignedStore ? 'Chưa chọn CH' : !historyFile ? (historyLoading ? 'Đang tải Sale_GR' : 'Chưa có Sale_GR tháng này') : row.inventoryStatus,row.check]
              .map((value,index)=><td key={columns[index+1]} data-label={columns[index+1]} className={index===columns.length-2 && row.check==='Cần kiểm tra' ? 'post-stock-alert' : undefined}>{value}</td>)}
          </tr>)}</tbody></table></div>
        <div className="recap-pagination"><span>{show(listed.length)} dòng</span><div>
          <button type="button" disabled={!page} onClick={()=>setPage(page-1)}>Trước</button>{' '}
          <button type="button" disabled={(page+1)*30>=listed.length} onClick={()=>setPage(page+1)}>Sau</button>
        </div></div>
      </section>
    </>}
  </div>;
}
