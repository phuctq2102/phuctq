import * as XLSX from 'xlsx';

export function exportPostInventory({title,filename,scope,summary,columns,details}, format) {
  const sections = [...summary,{title:'Chi tiết tồn sau kiểm kê',headers:columns,rows:details}];
  if (format === 'excel') {
    const book = XLSX.utils.book_new();
    const context = XLSX.utils.aoa_to_sheet([[title],...scope.map(line=>[line])]);
    context['!cols'] = [{wch:75}];
    XLSX.utils.book_append_sheet(book,context,'Phạm vi');
    for (const section of sections) {
      const sheet = XLSX.utils.aoa_to_sheet([section.headers,...section.rows]);
      sheet['!cols'] = section.headers.map((label,index)=>({wch:index===0 ? 40 : Math.max(14,label.length+2)}));
      sheet['!autofilter'] = {ref:sheet['!ref']};
      XLSX.utils.book_append_sheet(book,sheet,section.sheet ?? 'Chi tiết');
    }
    XLSX.writeFile(book,`${filename}.xlsx`,{compression:true});
    return;
  }

  const doc = document.implementation.createHTMLDocument(title);
  doc.documentElement.lang='vi';
  const charset = doc.createElement('meta');
  charset.setAttribute('charset','utf-8');
  doc.head.prepend(charset);
  const style = doc.createElement('style');
  style.textContent = `
    *{box-sizing:border-box}body{font:14px "Segoe UI",system-ui,sans-serif;color:#172940;margin:24px}
    h1,h2{margin:0 0 10px}p{margin:0 0 8px}section{margin-top:20px}
    .table-wrap{overflow:auto}table{border-collapse:collapse;width:100%}
    th,td{border:1px solid #d9e3ee;text-align:left;padding:7px;overflow-wrap:anywhere}
    th{background:#eaf0f7}td{font-variant-numeric:tabular-nums}
    @media print{@page{size:A4 landscape;margin:9mm}body{font-size:9pt;margin:0}
      *{print-color-adjust:exact;-webkit-print-color-adjust:exact}.table-wrap{overflow:visible}
      th,td{padding:3px}thead{display:table-header-group}tr{break-inside:avoid}h2{break-after:avoid}}`;
  doc.head.append(style);
  function add(parent,tag,value) {
    const element=doc.createElement(tag);
    element.textContent=value ?? '';
    parent.append(element);
    return element;
  }
  add(doc.body,'h1',title);
  for (const line of scope) add(doc.body,'p',line);
  for (const section of sections) {
    const block=add(doc.body,'section');
    add(block,'h2',section.title);
    const wrap=add(block,'div');
    wrap.className='table-wrap';
    const table=add(wrap,'table');
    const head=add(add(table,'thead'),'tr');
    section.headers.forEach(label=>add(head,'th',label).scope='col');
    const body=add(table,'tbody');
    section.rows.forEach(row=>{
      const tr=add(body,'tr');
      row.forEach(value=>add(tr,'td',value));
    });
  }
  const html='<!doctype html>\n'+doc.documentElement.outerHTML;
  if (format === 'print') {
    const win=window.open('','_blank');
    if (!win) throw Error('Trình duyệt đang chặn cửa sổ in. Vui lòng cho phép mở cửa sổ.');
    win.opener=null;
    win.document.open();
    win.document.write(html);
    win.document.close();
    Promise.resolve(win.document.fonts?.ready).then(()=>{win.focus();win.print();});
    return;
  }
  const url=URL.createObjectURL(new Blob([html],{type:'text/html;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;
  link.download=`${filename}.html`;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
