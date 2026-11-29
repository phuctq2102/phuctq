import React, { useEffect, useMemo, useState } from 'react';
import { analyzePostInventory, readPostInventory } from './postInventory';
import './postInventory.css';
import { supabase } from './supabase';

const decimal = new Intl.NumberFormat('vi-VN',{maximumFractionDigits:2});
const vnd = new Intl.NumberFormat('vi-VN',{style:'currency',currency:'VND'});
const pct = new Intl.NumberFormat('vi-VN',{style:'percent',maximumFractionDigits:1});
const show = (value, format=decimal) => value == null ? '—' : format.format(value);
const inputs = [['count','DSCL đã chốt'],['stock','Tồn kho SAP'],['history','Lịch sử bán và nhập (tùy chọn)']];
const columns = ['Mã và tên hàng','Tồn sổ DSCL','SL chốt','Đơn giá','GT tồn chốt','Nguồn giá','Ngày từ lần bán','Ngày từ lần nhập','HSD từ BC','% HSD đã dùng','Rủi ro'];

export default function PostInventoryDashboard() {
  const [files,setFiles] = useState({});
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [bc,setBc] = useState(null);
  const countFile = files.count;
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
  const [asOf,setAsOf] = useState(()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date()));
  const rows = useMemo(()=>files.count && files.stock ? analyzePostInventory(files.count.rows,files.stock.rows,files.history?.rows ?? [],asOf,bc?.file===countFile ? bc.shelfLife : undefined) : [],[files,asOf,bc,countFile]);
  const scoped = rows.filter(row=>!store || row.store===store);
  const matched = scoped.filter(row=>row.hasHistory).length;
  const listed = scoped.filter(row=>(filter==='all' || (filter==='cost' && row.value==null) || (filter==='risk' && row.qty>0 && (row.usage>=.5 || row.movement)))
    && `${row.sku} ${row.name} ${row.group}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a,b)=>(b.value ?? -Infinity)-(a.value ?? -Infinity) || a.sku.localeCompare(b.sku));
  const values=scoped.filter(row=>row.value!=null);
  const risks=scoped.filter(row=>row.qty>0 && (row.usage>=.5 || row.movement));
  const groups=new Map();
  for (const row of risks) {
    const flags=[row.usage>=.5 ? row.expiry : null,row.movement].filter(Boolean);
    for (const label of flags) {
      const group=groups.get(label) ?? {count:0,value:0,priced:0};
      group.count++; group.value+=row.value ?? 0; group.priced+=Number(row.value!=null);
      groups.set(label,group);
    }
  }

  async function load(event,kind) {
    const file=event.target.files[0];
    event.target.value='';
    if (!file) return;
    setBusy(true);setError('');
    try {
      const next=await readPostInventory(file,kind);
      setFiles(previous=>({...previous,[kind]:{name:file.name,rows:next}}));
      setStore('');setPage(0);
    } catch (err) {setError(`${file.name} · ${err.message}`);}
    finally {setBusy(false);}
  }

  return <div className="dashboard-view post-stock">
    <section className="panel dashboard-panel">
      <h2>Nguồn dữ liệu</h2>
      <div className="recap-filters">{inputs.map(([key,label])=><label key={key}>{label}
        <input type="file" accept=".xlsx,.xls" disabled={busy} onChange={e=>load(e,key)}/>
        {files[key] && <small>{files[key].name} · {decimal.format(files[key].rows.length)} dòng</small>}
      </label>)}</div>
      <p className="dashboard-caption">Giá ưu tiên theo Tồn kho SAP. Khi thiếu giá SAP, V10 lấy giá trị chênh lệch chia lượng chênh lệch của cùng mã trong DSCL nếu suy ra được đơn giá dương.</p>
      <p className="dashboard-caption">File lịch sử nhận cả Store, Article, Last GR Date, Last Sales Date và tên cột tương ứng bằng tiếng Việt. HSD lấy từ BC theo mã sản phẩm. Các file chỉ dùng trong phiên đang mở.</p>
      {countFile && bc?.file!==countFile && <p role="status">Đang tra HSD trong BC…</p>}
      {bc?.file===countFile && bc?.error && <p role="alert">Không đọc được HSD từ BC. {bc.error}</p>}
      {busy && <p role="status">Đang đọc Excel…</p>}{error && <p role="alert">{error}</p>}
    </section>
    {!!rows.length && <>
      <section className="panel dashboard-panel">
        <h2>Tồn kho đã chốt</h2>
        <div className="post-stock-kpis">
          {[
            ['GT tồn chốt đã định giá', values.length ? show(values.reduce((sum,row)=>sum+row.value,0),vnd):'—'],
            ['Mã/CH có tồn dương',show(scoped.filter(row=>row.qty>0).length)],
            ['Mã/CH chưa có giá trị tồn',show(scoped.length-values.length)],
            ['Mã/CH có cờ rủi ro',files.history ? show(risks.length):'—'],
          ].map(([label,value])=><div key={label}><small>{label}</small><strong>{value}</strong></div>)}
        </div>
        <p className="dashboard-caption">SL chốt lấy từ cột Số lượng được đếm. Giá trị tồn chốt = SL đã đếm × đơn giá.</p>
      </section>
      <section className="panel dashboard-panel">
        <h2>Phân tích rủi ro</h2>
        {files.history && <p className="dashboard-caption">
          Ghép được {show(matched)}/{show(scoped.length)} dòng tồn chốt theo mã CH và mã hàng.
          {!matched && ' Kiểm tra mã CH trong Sale_GR và DSCL.'}
        </p>}
        {groups.size ? <ul className="post-stock-risks">{[...groups].map(([label,g])=><li key={label}>{label}<strong>{show(g.count)} mã · {g.priced ? show(g.value,vnd):'Thiếu giá'}</strong></li>)}</ul>
          : <p className="dashboard-caption">{files.history ? 'Chưa ghi nhận cờ rủi ro trong dữ liệu có đủ căn cứ.' : 'Nhập file lịch sử để xem nhóm cận hạn, Non-Moving và nghi vấn tồn ảo.'}</p>}
        {files.history && <p className="dashboard-caption">HSD được ước tính theo lần nhập gần nhất. Một mã có thể có cả cờ HSD và cờ luân chuyển.</p>}
      </section>
      <section className="panel dashboard-panel">
        <h2>Chi tiết tồn sau kiểm kê</h2>
        <div className="recap-filters">
          <label>Cửa hàng<select value={store} onChange={e=>{setStore(e.target.value);setPage(0);}}><option value="">Tất cả</option>{[...new Set(rows.map(r=>r.store))].sort().map(key=><option key={key}>{key}</option>)}</select></label>
          <label>Ngày phân tích<input type="date" value={asOf} onChange={e=>{setAsOf(e.target.value);setPage(0);}}/></label>
          <label>Mã hoặc tên hàng<input type="search" value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/></label>
          <label>Trạng thái<select value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}}><option value="all">Tất cả</option><option value="cost">Thiếu giá trị tồn</option><option value="risk">Có cờ rủi ro</option></select></label>
        </div>
        <div className="tablewrap"><table className="post-stock-table"><thead><tr>{columns.map(label=><th key={label} scope="col">{label}</th>)}</tr></thead>
          <tbody>{listed.slice(page*30,page*30+30).map(row=><tr key={row.key}>
            <th scope="row">{row.sku} · {row.name}<small>{row.store} · {row.unit} · {row.group}</small></th>
            {[show(row.book),show(row.qty),show(row.price,vnd),show(row.value,vnd),row.source,show(row.saleDays),show(row.receiptDays),row.life===9999 ? 'Không áp dụng' : show(row.life),show(row.usage,pct),row.qty>0 ? [row.expiry,row.movement].filter(Boolean).join(' · ') || '—' : '—']
              .map((value,index)=><td key={columns[index+1]} data-label={columns[index+1]}>{value}</td>)}
          </tr>)}</tbody></table></div>
        <div className="recap-pagination"><span>{show(listed.length)} dòng</span><div>
          <button type="button" disabled={!page} onClick={()=>setPage(page-1)}>Trước</button>{' '}
          <button type="button" disabled={(page+1)*30>=listed.length} onClick={()=>setPage(page+1)}>Sau</button>
        </div></div>
      </section>
    </>}
  </div>;
}
