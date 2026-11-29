import React, { useState } from 'react';
import MonthDashboard from './MonthDashboard';
import Dashboard from './Dashboard';
import RecapDashboard from './RecapDashboard';
import DashboardDsclImport from './DashboardDsclImport';

export default function InventoryDashboard({ syncRevision }) {
  const [tab, setTab] = useState('day');
  const [monthOpened, setMonthOpened] = useState(false);
  const [workingOpen, setWorkingOpen] = useState(false);
  const [dsclRevision, setDsclRevision] = useState(0);

  return <div className="dashboard-view">
    <div className="inventory-dashboard-tabs" role="group" aria-label="Loại báo cáo kiểm kê">
      <button type="button" aria-pressed={tab === 'day'} onClick={() => setTab('day')}>Dashboard ngày D</button>
      <button type="button" aria-pressed={tab === 'month'} onClick={() => { setMonthOpened(true); setTab('month'); }}>Dashboard tháng</button>
    </div>
    <div className="dashboard-view" hidden={tab !== 'day'}>
    <DashboardDsclImport onSaved={() => setDsclRevision(value => value + 1)}/>
    <RecapDashboard dayOnly syncRevision={syncRevision} dsclRevision={dsclRevision}/>
    <details className="panel" onToggle={event => setWorkingOpen(event.currentTarget.open)}>
      <summary>DSCL đang làm việc</summary>
      {workingOpen && <Dashboard syncRevision={syncRevision}/>}
    </details>
    </div>
    {monthOpened && <div hidden={tab !== 'month'}><MonthDashboard syncRevision={syncRevision}/></div>}
  </div>;
}
