import { recapRowKey } from './recapData';

export const monthlyLossRate = 0.003;
export const lossThresholds = [monthlyLossRate, 0.005, 0.007, 0.01];

export function splitMonthlyPeriods(rows, choices) {
  const groups = new Map();
  for (const row of rows) {
    const key = `${row.ngay_moi.slice(0, 7)}|${row.ma_ch}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const resolved = [];
  const ambiguous = [];
  for (const [key, periods] of groups) {
    const chosen = periods.length === 1 ? periods[0] : periods.find(row => recapRowKey(row) === choices[key]);
    if (chosen) resolved.push(chosen);
    if (periods.length > 1) ambiguous.push({ key, periods, chosen });
  }
  return { resolved, ambiguous };
}

export function monthMetrics(rows) {
  const ready = rows.filter(row => row.complete);
  const rateReady = ready.filter(row => Number(row.doanh_thu) > 0);
  const moneyReady = ready.filter(row => Number(row.doanh_thu) >= 0);
  const sum = (list, field) => list.reduce((total, row) => total + Number(row[field]), 0);
  const revenue = ready.length ? sum(ready, 'doanh_thu') : null;
  const amount = ready.length ? sum(ready, 'clkk') : null;
  const exceed = row => Math.max(0, Math.max(0, -Number(row.clkk)) - Number(row.doanh_thu) * monthlyLossRate);
  const tolerance = 0.000001;
  const ratios = Array(lossThresholds.length + 1).fill(0);
  for (const row of rateReady) {
    const band = lossThresholds.findIndex(limit => -row.ratio <= limit + Number.EPSILON);
    ratios[band === -1 ? lossThresholds.length : band]++;
  }
  const moneyBands = [0, 0, 0, 0, 0];
  for (const row of moneyReady) {
    const value = exceed(row);
    const index = value <= tolerance ? 0 : value <= 1e7 + tolerance ? 1 : value <= 3e7 + tolerance ? 2 : value <= 5e7 + tolerance ? 3 : 4;
    moneyBands[index]++;
  }
  return {
    count: ready.length, rateCount: rateReady.length, amount, revenue,
    ratio: revenue > 0 ? amount / revenue : null,
    excess: moneyReady.length ? moneyReady.reduce((total, row) => total + exceed(row), 0) : null,
    ratios, moneyBands,
    top: moneyReady.map(row => ({ ...row, over: exceed(row) })).filter(row => row.over > tolerance)
      .sort((a,b) => b.over - a.over || a.ma_ch.localeCompare(b.ma_ch)).slice(0,10),
  };
}

export function monthGroups(rows, field) {
  const groups = new Map();
  for (const row of rows) {
    const value = field === 'month' ? row.ngay_moi.slice(0,7) : row[field];
    const key = field === 'qlkv' ? JSON.stringify([row.gdv, value]) : value;
    if (!groups.has(key)) groups.set(key, { key, label: value, gdv: field === 'qlkv' ? row.gdv : null, rows: [] });
    groups.get(key).rows.push(row);
  }
  return [...groups.values()].map(group => ({ ...group, ...monthMetrics(group.rows) }));
}
