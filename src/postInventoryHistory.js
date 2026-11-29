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
