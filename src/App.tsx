import { useEffect, useRef } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ConfirmSheet } from './components/ConfirmSheet';
import { MicPanel } from './components/MicPanel';
import { MicFab, PhoneShell, Toast } from './components/PhoneShell';
import { TabBar } from './components/TabBar';
import { Today } from './screens/today/Today';
import { useAppStore } from './store/useAppStore';
import { StaffClock } from './screens/staff/StaffClock';
import { StaffShifts } from './screens/staff/StaffShifts';
import { StaffTasks } from './screens/staff/StaffTasks';
import { Profile } from './screens/profile/Profile';
import { Stores } from './screens/stores/Stores';
import { Schedule } from './screens/schedule/Schedule';
import { Procurement } from './screens/procurement/Procurement';
import { Cash } from './screens/cash/Cash';
import { Insights } from './screens/insights/Insights';
import { Tax } from './screens/tax/Tax';
import { StaffChat } from './screens/staff/StaffChat';
import { StaffPayroll } from './screens/staff/StaffPayroll';

function ScreenOutlet() {
  const ref = useRef<HTMLElement | null>(null);
  const { pathname } = useLocation();
  const role = useAppStore((s) => s.role);

  useEffect(() => {
    ref.current?.scrollTo({ top: 0 });
  }, [pathname]);

  const staffAllowed = pathname.startsWith('/staff') || pathname === '/profile';
  const redirect =
    role === 'staff' && !staffAllowed
      ? '/staff/shifts'
      : role !== 'staff' && pathname.startsWith('/staff')
        ? '/'
        : null;

  return (
    <main ref={ref} className="hide-scrollbar min-h-0 flex-1 overflow-y-auto">
      {redirect ? <Navigate to={redirect} replace /> : null}
      <Routes>
        <Route path="/" element={<Today />} />
        <Route path="/schedule" element={<Schedule />} />
        <Route path="/procurement" element={<Procurement />} />
        <Route path="/cash" element={<Cash />} />
        <Route path="/insights" element={<Insights />} />
        <Route path="/tax" element={<Tax />} />
        <Route path="/stores" element={<Stores />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/staff" element={<Navigate to="/staff/shifts" replace />} />
        <Route path="/staff/shifts" element={<StaffShifts />} />
        <Route path="/staff/clock" element={<StaffClock />} />
        <Route path="/staff/tasks" element={<StaffTasks />} />
        <Route path="/staff/chat" element={<StaffChat />} />
        <Route path="/staff/payroll" element={<StaffPayroll />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </main>
  );
}

export default function App() {
  return (
    <PhoneShell>
      <ScreenOutlet />
      <MicFab />
      <TabBar />
      <MicPanel />
      <ConfirmSheet />
      <Toast />
    </PhoneShell>
  );
}
