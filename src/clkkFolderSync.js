import { supabase } from './supabase';
import { imports } from './clkkImports';
import { readClkkFile } from './clkkData';

export const pendingHcxlDate = '0001-01-01';
export const resetStampKey = 'v10.clkk.folder-reset-at';
const receiptPrefix = 'v10.clkk.folder-receipt.';
const syncLock = 'v10.clkk.folder-write';
const names = {
  'lich kk': 'schedule', 'lich kiem ke': 'schedule',
  'up file trc va trong thang kk': 'sap', 'doanh thu va clkk sap': 'sap',
  'hcxl': 'hcxl', 'gt hcxl': 'hcxl',
  'ds nhan su': 'staff', 'danh muc nhan su': 'staff',
};

export function folderFileKind(filename) {
  if (!/\.xlsx?$/i.test(filename) || filename.startsWith('~$')) return null;
  const name = filename.replace(/\.xlsx?$/i, '').normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .toLowerCase().replaceAll('đ', 'd').replace(/[^a-z0-9]+/g, ' ').trim();
  return Object.hasOwn(names, name) ? names[name] : null;
}

export function withFolderWriteLock(task) {
  return globalThis.navigator?.locks ? navigator.locks.request(syncLock, task) : task();
}

async function contentHash(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function syncFile(kind, file, resetAt, cancelled) {
  const config = imports[kind];
  const bytes = await file.arrayBuffer();
  const fileKey = kind + '.' + await contentHash(bytes);
  const key = receiptPrefix + (kind === 'hcxl' ? 'pending-v2.' : '') + (resetAt ? resetAt + '.' : '') + fileKey;
  const receipts = JSON.parse(localStorage.getItem(key) ?? '[]');
  if (receipts.includes('*') || cancelled()) return {};
  const rows = await readClkkFile({ arrayBuffer: async () => bytes }, config.parse, config);
  const payload = kind === 'hcxl' ? rows.map(row => ({ ...row, ngay_moi: pendingHcxlDate })) : rows;
  if (payload.length && !cancelled()) {
    const { error } = await supabase.rpc('v10_clkk_folder_write', {
      p_kind: kind === 'hcxl' ? 'hcxl_pending' : kind, p_rows: payload, p_reset_at: resetAt, p_modified_at: new Date(file.lastModified).toISOString(),
    });
    if (error) throw error;
    localStorage.setItem(key, JSON.stringify(['*']));
    return { saved: payload.length };
  }
  if (!cancelled() && !payload.length) localStorage.setItem(key, JSON.stringify(['*']));
  return {};
}

export async function syncClkkFolder(directory, cancelled) {
  return withFolderWriteLock(async () => {
    const { data, error } = await supabase.from('v10_clkk_folder_state').select('reset_at').maybeSingle();
    if (error) throw error;
    const resetAt = data?.reset_at ?? null;
    const cutoff = Math.max(Number(localStorage.getItem(resetStampKey) ?? 0), resetAt ? Date.parse(resetAt) : 0);
    const issues = [];
    let saved = 0;
    const candidates = [];
    let recognized = 0;
    for await (const entry of directory.values()) {
      if (cancelled()) return { saved, issues };
      const kind = entry.kind === 'file' && folderFileKind(entry.name);
      if (!kind) continue;
      recognized++;
      try {
        const file = await entry.getFile();
        if (file.lastModified <= cutoff) {
          issues.push(`${entry.name}: File có trước lần Reset. Chọn file ở mục nhập thủ công nếu muốn nhập lại.`);
        } else if (Date.now() - file.lastModified >= 2000) {
          candidates.push({ kind, file });
        }
      } catch (error) {
        issues.push(`${entry.name}: ${error.message}`);
      }
    }
    if (!recognized) issues.push('Không tìm thấy file Excel có tên phù hợp trong thư mục đã chọn. Kiểm tra danh sách tên file bên trên.');
    candidates.sort((a, b) => a.file.lastModified - b.file.lastModified || a.file.name.localeCompare(b.file.name));
    const scheduleFile = candidates.filter(item => item.kind === 'schedule').at(-1)?.file;
    if (scheduleFile && !cancelled()) {
      try {
        const result = await syncFile('schedule', scheduleFile, resetAt, cancelled);
        saved += result.saved ?? 0;
      } catch (error) {
        issues.push(`${scheduleFile.name}: ${error.message}`);
      }
    }
    for (const { kind, file } of candidates) {
      if (cancelled()) break;
      if (kind === 'schedule') continue;
      try {
        const result = await syncFile(kind, file, resetAt, cancelled);
        saved += result.saved ?? 0;
      } catch (error) {
        issues.push(`${file.name}: ${error.message}`);
      }
    }
    return { saved, issues };
  });
}
