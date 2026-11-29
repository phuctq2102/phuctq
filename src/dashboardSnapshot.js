import base from './style.css?inline';
import redesign from './redesign.css?inline';
import dashboard from './dashboard.css?inline';
import monthlyStyle from './monthDashboard.css?inline';

export function saveDashboardSnapshot(root, industry, print = false, monthly = null) {
  if (!root) throw new Error('Không tìm thấy Dashboard.');
  const clone = root.cloneNode(true);
  const label = root.querySelector('.dashboard-industry-select')?.selectedOptions[0]?.textContent || 'Tất cả MCH3';
  clone.querySelector('.dashboard-controls')?.remove();
  clone.querySelector('.dashboard-period-picker')?.remove();
  clone.querySelectorAll('[data-snapshot-hide]').forEach(el => el.remove());
  clone.querySelectorAll('button.monthly-link').forEach(button => button.replaceWith(document.createTextNode(button.textContent)));
  clone.querySelectorAll('button, [role="status"]').forEach(el => el.remove());
  const meta = document.createElement('p');
  meta.className = 'dashboard-caption';
  meta.textContent = monthly ? monthly.scope : `Ngành hàng: ${label} | Sao lưu: ${new Date().toLocaleString('vi-VN')}`;
  if (monthly) clone.querySelector('.dashboard-period-context')?.after(meta);
  else clone.querySelector('.dashboard-toolbar > div')?.append(meta);
  const doc = document.implementation.createHTMLDocument(monthly?.title ?? 'Dashboard kiểm kê');
  doc.documentElement.lang = 'vi';
  const charset = doc.createElement('meta'); charset.setAttribute('charset','utf-8'); doc.head.prepend(charset);
  const viewport = doc.createElement('meta'); viewport.name='viewport'; viewport.content='width=device-width, initial-scale=1'; doc.head.append(viewport);
  const style = doc.createElement('style');
  style.textContent = [base, redesign, dashboard, monthly ? monthlyStyle : '', `body{padding:20px;max-width:1500px;margin:auto}.dashboard-scroll{max-height:none!important;overflow:visible!important}.dashboard-scroll th{position:static}.dashboard-mch-table{white-space:normal}.dashboard-ranking{grid-template-columns:minmax(0,1fr)}.dashboard-panel{align-content:start} @media print{@page{size:A4 landscape;margin:10mm}*{print-color-adjust:exact;-webkit-print-color-adjust:exact}body{padding:0;background:white}.dashboard-view,.dashboard-panel,.dashboard-split,.dashboard-ranking{display:block}.dashboard-view>*,.dashboard-split>*,.dashboard-ranking>li{margin-bottom:10px}.dashboard-product-card,.dashboard-mch2-group,.dashboard-kpis,tr{break-inside:avoid}.dashboard-panel h2{break-after:avoid}thead{display:table-header-group}.dashboard-scroll{overflow:visible!important}}`].join('\n');
  if (monthly) style.textContent += `
    .monthly-chart-list,.monthly-mch3,.monthly-view .tablewrap{max-height:none;overflow:visible}
    .monthly-table th{position:static}
    @media print {
      .monthly-view{font-size:9pt}
      .monthly-view .panel{box-shadow:none;padding:8px}
      .monthly-view .dashboard-hero{background:#f2f1fa;color:#232344}
      .monthly-view .dashboard-hero h2,.monthly-view .dashboard-hero p,.monthly-view .dashboard-hero .monthly-cards>div,.monthly-view .dashboard-hero .monthly-cards small{color:#232344}
      .monthly-view .dashboard-hero [data-metric="stores"]{--kpi-accent:#203b66}
      .monthly-view .dashboard-hero [data-metric="variance"]{--kpi-accent:#942a42}
      .monthly-view .dashboard-hero [data-metric="revenue"]{--kpi-accent:#185946}
      .monthly-view .dashboard-hero [data-metric="ratio"]{--kpi-accent:#583a92}
      .monthly-view .dashboard-hero [data-metric="excess"]{--kpi-accent:#764515}
      .monthly-view .monthly-cards{grid-template-columns:repeat(5,minmax(0,1fr))}
      .monthly-view .monthly-table :is(th,td){white-space:normal;overflow-wrap:anywhere;padding:4px}
      .monthly-chart-list{display:block}
      .monthly-chart-list li{break-inside:avoid;margin-bottom:7px}
    }`;
  doc.head.append(style); doc.body.append(clone);
  const html = '<!doctype html>\n' + doc.documentElement.outerHTML;
  if (print) {
    const win = window.open('', '_blank');
    if (!win) throw new Error('Vui lòng cho phép mở cửa sổ in.');
    win.opener = null; win.document.open(); win.document.write(html); win.document.close();
    Promise.resolve(win.document.fonts?.ready).then(() => {win.focus();win.print();});
  } else {
    const url = URL.createObjectURL(new Blob([html], {type:'text/html;charset=utf-8'}));
    const a = document.createElement('a'); a.href=url; a.download=monthly?.filename ?? `Dashboard_${new Date().toISOString().slice(0,10)}.html`; a.click(); setTimeout(()=>URL.revokeObjectURL(url), 30000);
  }
}
