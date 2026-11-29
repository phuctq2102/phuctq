import * as XLSX from 'xlsx/xlsx.mjs';

const normalize = value => String(value ?? '').replace(/[đĐ]/g, 'd')
  .normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const code = value => String(value ?? '').trim();
const number = value => value == null || code(value) === '' || !Number.isFinite(Number(value)) ? null : Number(value);
const schemas = {
  count: { store:'Nhà máy',sku:'Vật tư',unit:'Đơn vị đo lường cb',name:'Mô tả vật tư',group:'Nhóm vật tư',
    qty:'Số lượng được đếm',book:'Số lượng trên sổ',delta:'Lượng chênh lệch',deltaValue:'Số tiền chênh lệch' },
  prices: { sku:'Article',price:'Đơn giá' },
  history: { store:'Nhà máy',sku:'Vật tư',sale:'Ngày bán gần nhất',receipt:'Ngày nhập gần nhất' },
};
const historyHeaders = {store:'Store',sku:'Article',sale:'Last Sales Date',receipt:'Last GR Date'};
const materialKey = row => JSON.stringify([row.store,row.sku,row.unit]);
const historyKey = row => JSON.stringify([row.store,row.sku]);

export async function readPostInventory(file, kind) {
  const book = XLSX.read(await file.arrayBuffer(), { cellDates:true });
  const schema = schemas[kind];
  let looksLikeDscl = false;
  for (const sheet of book.SheetNames) {
    const grid = XLSX.utils.sheet_to_json(book.Sheets[sheet], { header:1, defval:null });
    if (kind === 'prices') looksLikeDscl ||= grid.some(row => row.some(cell => normalize(cell) === normalize(schemas.count.qty)));
    const fields = Object.entries(schema).map(([field,label]) => [
      field, new Set([label, ...(kind === 'history' ? [historyHeaders[field], ...(field === 'sale' ? ['Last Sale Date'] : [])] : [])].map(normalize)),
    ]);
    let columns;
    const header = grid.findIndex(row => {
      const names = row.map(normalize);
      columns = fields.map(([field, aliases]) => [field,names.findIndex(name => aliases.has(name))]);
      return columns.every(([,index]) => index >= 0);
    });
    if (header < 0) continue;
    const rows = grid.slice(header+1).map(row => Object.fromEntries(columns.map(([field,i]) => [field,row[i]])))
      .filter(row => code(row.sku) && (kind === 'prices' || code(row.store)))
      .map(row => ({...row,store:code(row.store),sku:code(row.sku),unit:code(row.unit)}));
    if (rows.length && kind === 'prices') {
      const prices = new Map();
      for (const {sku,price} of rows) {
        if (code(price)==='') continue;
        const value = number(price);
        if (value == null || value < 0) throw new Error(`Đơn giá của mã ${sku} phải là số từ 0 trở lên.`);
        if (prices.has(sku) && prices.get(sku)!==value) throw new Error(`Mã ${sku} có nhiều đơn giá khác nhau.`);
        prices.set(sku,value);
      }
      if (prices.size) return [...prices].map(([sku,price])=>({sku,price}));
    } else if (rows.length) return rows;
  }
  if (looksLikeDscl) throw new Error('Đây là file DSCL. Dashboard đã lấy DSCL từ Danh sách mã hàng. Hãy chọn file Đơn giá có cột Article và Đơn giá.');
  const labels = kind === 'history' ? Object.values(historyHeaders) : Object.values(schema);
  throw new Error(`Không tìm thấy dòng dữ liệu với các cột: ${labels.join(', ')}.`);
}

function dayNumber(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Math.floor(value) - 25569;
  if (value instanceof Date) return Number.isFinite(+value) ? Math.floor(+value / 86400000) : null;
  const input = code(value);
  const local = input.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  const iso = local ? `${local[3]}-${local[2].padStart(2,'0')}-${local[1].padStart(2,'0')}` : input;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const timestamp = Date.parse(iso);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0,10) === iso
    ? timestamp / 86400000 : null;
}

export function analyzePostInventory(count, unitPrices, history, asOf, shelfLife = new Map()) {
  const prices = new Map(unitPrices.map(row=>[row.sku,row.price]));
  const entries = new Map();
  for (const row of count) {
    const key = materialKey(row);
    const item = entries.get(key) ?? {...row,qty:0,book:0,delta:0,deltaValue:0,missingCount:false,missingBook:false,missingDelta:false};
    const qty = number(row.qty), book = number(row.book);
    const delta = number(row.delta) ?? (qty != null && book != null ? qty-book : null);
    const value = number(row.deltaValue);
    item.missingCount ||= qty == null;
    item.missingBook ||= book == null;
    item.missingDelta ||= delta == null || value == null;
    item.qty += qty ?? 0;
    item.book += book ?? 0;
    item.delta += delta ?? 0;
    item.deltaValue += value ?? 0;
    entries.set(key,item);
  }
  const historyBySku = new Map(history.map(row => [historyKey(row),row]));
  const historyStores = new Set(history.map(row => row.store));
  const today = dayNumber(asOf);
  return [...entries].map(([key,item]) => {
    const filePrice = prices.get(item.sku);
    const dsclPrice = !item.missingDelta && item.delta ? item.deltaValue / item.delta : null;
    const price = filePrice >= 0 ? filePrice : dsclPrice > 0 ? dsclPrice : null;
    const qty = item.missingCount ? null : item.qty;
    const value = qty === 0 ? 0 : qty != null && price != null ? qty * price : null;
    const h = historyBySku.get(historyKey(item));
    const saleDay = dayNumber(h?.sale), receiptDay = dayNumber(h?.receipt);
    const elapsed = day => {
      return day == null || today == null || day > today ? null : today-day;
    };
    const saleDays = elapsed(saleDay), receiptDays = elapsed(receiptDay);
    const life = shelfLife.get(item.sku) ?? null;
    const usage = receiptDays != null && life > 0 && life !== 9999 ? receiptDays / life : null;
    const expiry = usage == null ? null : usage >= 1 ? 'Hết HSD ước tính' : usage >= .85 ? 'Cận hạn ≥ 85%' : usage >= .70 ? 'Cận hạn ≥ 70%' : usage >= .50 ? 'Cận hạn ≥ 50%' : 'HSD < 50%';
    const hasStoreHistory = historyStores.has(item.store);
    const noSale = hasStoreHistory && (!code(h?.sale) || ['nosale','nosales','noslae'].includes(normalize(h?.sale)));
    const noReceipt = hasStoreHistory && receiptDays == null;
    const threshold = [365,180,90].find(days => saleDays != null && receiptDays != null && saleDays >= days && receiptDays >= days);
    const movement = threshold ? `Nghi vấn tồn ảo cao (≥${threshold} ngày)` : noSale || (saleDays != null && saleDays >= 90) ? 'Non-Moving' : null;
    const expiryTimestamp = (receiptDay + life) * 86400000;
    const expiryDate = receiptDays != null && life > 0 && expiryTimestamp <= Date.UTC(9999,11,31)
      ? new Date(expiryTimestamp).toISOString().slice(0,10) : null;
    const hsdStatus = noReceipt ? 'Không phát sinh NK'
      : life === 9999 ? 'HSD < 50%'
      : !(life > 0) ? 'HSD < 50%'
      : expiry ?? 'Chưa khớp Sale_GR';
    const inventoryStatus = !hasStoreHistory ? 'Chưa khớp Sale_GR'
      : movement ?? (saleDays == null ? 'Thiếu ngày bán hợp lệ' : 'Chưa ghi nhận bất thường');
    const hsdRisk = qty > 0 && usage >= .5;
    const movementRisk = qty > 0 && Boolean(movement);
    const needsData = qty == null || (qty > 0 && (value == null || (life !== 9999 && usage == null) || saleDays == null || receiptDays == null));
    const check = hsdRisk || movementRisk ? 'Cần kiểm tra' : needsData ? 'Thiếu dữ liệu' : qty <= 0 ? 'Không có tồn dương' : 'Chưa ghi nhận bất thường';
    return {...item,key,qty,book:item.missingBook ? null : item.book,price,
      source:filePrice >= 0 ? 'File đơn giá' : dsclPrice > 0 ? 'DSCL' : 'Thiếu đơn giá',
      value,saleDay,receiptDay,saleDays,receiptDays,noSale,noReceipt,hasStoreHistory,hasHistory:Boolean(h),life,usage,expiryDate,hsdStatus,inventoryStatus,hsdRisk,movementRisk,needsData,check};
  });
}
