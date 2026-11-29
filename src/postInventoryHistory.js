export function monthlySaleHistory(key, file) {
  return new Promise((resolve,reject) => {
    const open = indexedDB.open('v10-inventory-history',1);
    open.onupgradeneeded = () => open.result.createObjectStore('months');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const transaction = db.transaction('months',file ? 'readwrite' : 'readonly');
      const store = transaction.objectStore('months');
      const request = file ? store.put(file,key) : store.get(key);
      transaction.oncomplete = () => {db.close();resolve(request.result);};
      transaction.onabort = () => {db.close();reject(transaction.error);};
    };
  });
}

async function readSharedWorkbook(supabase, path) {
  const bucket = supabase.storage.from('v10-sale-gr');
  const { data: files, error: listError } = await bucket.list('',{search:path,limit:10});
  if (listError) throw listError;
  if (!files.some(file=>file.name===path)) return null;
  const { data, error } = await bucket.download(path);
  if (error) throw error;
  return data;
}

async function saveSharedWorkbook(supabase, path, file) {
  const { error } = await supabase.storage.from('v10-sale-gr').upload(path,file,{
    upsert:true,cacheControl:'0',contentType:'application/octet-stream',
  });
  if (error) throw error;
}

export const readSharedSaleHistory = (supabase,month) => readSharedWorkbook(supabase,`${month}.xlsx`);
export const saveSharedSaleHistory = (supabase,month,file) => saveSharedWorkbook(supabase,`${month}.xlsx`,file);
export const readSharedUnitPrices = supabase => readSharedWorkbook(supabase,'don-gia.xlsx');
export const saveSharedUnitPrices = (supabase,file) => saveSharedWorkbook(supabase,'don-gia.xlsx',file);
