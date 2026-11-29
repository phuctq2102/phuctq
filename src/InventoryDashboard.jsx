import React, { useState } from 'react';
import MonthDashboard from './MonthDashboard';
import RecapDashboard from './RecapDashboard';

export default function InventoryDashboard({ syncRevision }) {
  const [tab, setTab] = useState('day');
  const [monthOpened, setMonthOpened] = useState(false);

  return <div className="dashboard-view">
    <div className="inventory-dashboard-tabs" role="group" aria-label="Loại báo cáo kiểm kê">
      <button type="button" aria-pressed={tab === 'day'} onClick={() => setTab('day')}>Dashboard ngày D</button>
      <button type="button" aria-pressed={tab === 'month'} onClick={() => { setMonthOpened(true); setTab('month'); }}>Dashboard tháng</button>
    </div>
    <div className="dashboard-view" hidden={tab !== 'day'}>
      <RecapDashboard dayOnly syncRevision={syncRevision}/>
    </div>
    {monthOpened && <div hidden={tab !== 'month'}><MonthDashboard syncRevision={syncRevision}/></div>}
  </div>;
}
