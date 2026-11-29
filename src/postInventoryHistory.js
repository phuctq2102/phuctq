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

export async function readSharedSaleHistory(supabase, month) {
  const bucket = supabase.storage.from('v10-sale-gr');
  const path = `${month}.xlsx`;
  const { data: files, error: listError } = await bucket.list('',{search:path,limit:10});
  if (listError) throw listError;
  if (!files.some(file=>file.name===path)) return null;
  const { data, error } = await bucket.download(path);
  if (error) throw error;
  return data;
}

export async function saveSharedSaleHistory(supabase, month, file) {
  const { error } = await supabase.storage.from('v10-sale-gr').upload(`${month}.xlsx`,file,{
    upsert:true,cacheControl:'0',contentType:'application/octet-stream',
  });
  if (error) throw error;
}
