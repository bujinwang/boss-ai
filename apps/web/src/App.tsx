import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { AssistantPanel } from './components/AssistantPanel';
import { AppShell } from './components/AppShell';
import { ErrorState } from './components/ui';
import { useActiveMembership, useAppStore } from './store/appStore';
import { sessionKey, useSessionQuery } from './auth/session';
import type { SessionEnvelope } from './auth/session';
import { LoginPage } from './screens/auth/LoginPage';
import { RegisterPage } from './screens/auth/RegisterPage';
import { ForgotPasswordPage } from './screens/auth/ForgotPasswordPage';
import { ResetPasswordPage } from './screens/auth/ResetPasswordPage';
import { VerifyEmailPage } from './screens/auth/VerifyEmailPage';
import { AcceptInvitePage } from './screens/auth/AcceptInvitePage';
const DashboardPage = lazy(() =>
  import('./screens/dashboard/DashboardPage').then((m) => ({ default: m.DashboardPage })),
);
const SchedulePage = lazy(() =>
  import('./screens/schedule/SchedulePage').then((m) => ({ default: m.SchedulePage })),
);
const ProcurementPage = lazy(() =>
  import('./screens/procurement/ProcurementPage').then((m) => ({ default: m.ProcurementPage })),
);
const CashPage = lazy(() =>
  import('./screens/cash/CashPage').then((m) => ({ default: m.CashPage })),
);
const InsightsPage = lazy(() =>
  import('./screens/insights/InsightsPage').then((m) => ({ default: m.InsightsPage })),
);
const PayrollPage = lazy(() =>
  import('./screens/payroll/PayrollPage').then((m) => ({ default: m.PayrollPage })),
);
const StoresPage = lazy(() =>
  import('./screens/stores/StoresPage').then((m) => ({ default: m.StoresPage })),
);
const SettingsPage = lazy(() =>
  import('./screens/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })),
);
const StaffShiftsPage = lazy(() =>
  import('./screens/staff/StaffShiftsPage').then((m) => ({ default: m.StaffShiftsPage })),
);
const StaffClockPage = lazy(() =>
  import('./screens/staff/StaffClockPage').then((m) => ({ default: m.StaffClockPage })),
);
const StaffTasksPage = lazy(() =>
  import('./screens/staff/StaffTasksPage').then((m) => ({ default: m.StaffTasksPage })),
);
const StaffChatPage = lazy(() =>
  import('./screens/staff/StaffChatPage').then((m) => ({ default: m.StaffChatPage })),
);
const StaffPayrollPage = lazy(() =>
  import('./screens/staff/StaffPayrollPage').then((m) => ({ default: m.StaffPayrollPage })),
);

function Splash() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-bg">
      <div className="flex flex-col items-center gap-3">
        <span className="flex h-14 w-14 items-center justify-center rounded-[16px] bg-brand text-2xl font-bold text-white shadow-float">
          掌
        </span>
        <div className="flex items-center gap-2 text-small text-ink-3">
          <Loader2 size={15} className="animate-spin" /> 正在加载…
        </div>
      </div>
    </div>
  );
}

function SessionError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div className="w-full max-w-md">
        <ErrorState message="无法加载账号信息，请检查网络或稍后重试。" onRetry={onRetry} />
      </div>
    </div>
  );
}

function PublicOnly({ children }: { children: ReactNode }) {
  const query = useSessionQuery();
  const session = query.data?.session ?? null;
  if (query.isLoading) return <Splash />;
  if (query.isError) return <SessionError onRetry={() => void query.refetch()} />;
  if (session) {
    const staff = session.memberships[0]?.role === 'staff';
    return <Navigate to={staff ? '/staff/shifts' : '/'} replace />;
  }
  return <>{children}</>;
}

function ProtectedLayout() {
  const query = useSessionQuery();
  const location = useLocation();
  const session = query.data?.session ?? null;
  if (query.isLoading) return <Splash />;
  if (query.isError) return <SessionError onRetry={() => void query.refetch()} />;
  if (!session) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return (
    <>
      <AppShell session={session} />
      <AssistantPanel session={session} />
    </>
  );
}

function RoleGate({ staff, children }: { staff: boolean; children: ReactNode }) {
  const { data } = useSessionQuery();
  const session = data?.session ?? null;
  const membership = useActiveMembership(session);
  if (!membership) return <Splash />;
  const isStaff = membership.role === 'staff';
  if (staff && !isStaff) return <Navigate to="/" replace />;
  if (!staff && isStaff) return <Navigate to="/staff/shifts" replace />;
  return <>{children}</>;
}

export default function App() {
  const queryClient = useQueryClient();
  const toast = useAppStore((s) => s.toast);
  const clearToast = useAppStore((s) => s.clearToast);

  useEffect(() => {
    const onUnauthorized = () => {
      queryClient.clear();
      queryClient.setQueryData<SessionEnvelope>(sessionKey, { session: null });
    };
    window.addEventListener('bossai:unauthorized', onUnauthorized);
    return () => window.removeEventListener('bossai:unauthorized', onUnauthorized);
  }, [queryClient]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(clearToast, 3200);
    return () => window.clearTimeout(timer);
  }, [toast, clearToast]);

  return (
    <Suspense fallback={<Splash />}>
      <Routes>
      <Route
        path="/login"
        element={
          <PublicOnly>
            <LoginPage />
          </PublicOnly>
        }
      />
      <Route
        path="/register"
        element={
          <PublicOnly>
            <RegisterPage />
          </PublicOnly>
        }
      />
      <Route
        path="/forgot-password"
        element={
          <PublicOnly>
            <ForgotPasswordPage />
          </PublicOnly>
        }
      />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/verify-email" element={<VerifyEmailPage />} />
      <Route path="/accept-invite" element={<AcceptInvitePage />} />

      <Route element={<ProtectedLayout />}>
        <Route
          path="/"
          element={
            <RoleGate staff={false}>
              <DashboardPage />
            </RoleGate>
          }
        />
        <Route
          path="/schedule"
          element={
            <RoleGate staff={false}>
              <SchedulePage />
            </RoleGate>
          }
        />
        <Route
          path="/procurement"
          element={
            <RoleGate staff={false}>
              <ProcurementPage />
            </RoleGate>
          }
        />
        <Route
          path="/cash"
          element={
            <RoleGate staff={false}>
              <CashPage />
            </RoleGate>
          }
        />
        <Route
          path="/insights"
          element={
            <RoleGate staff={false}>
              <InsightsPage />
            </RoleGate>
          }
        />
        <Route
          path="/payroll"
          element={
            <RoleGate staff={false}>
              <PayrollPage />
            </RoleGate>
          }
        />
        <Route
          path="/stores"
          element={
            <RoleGate staff={false}>
              <StoresPage />
            </RoleGate>
          }
        />
        <Route path="/settings" element={<SettingsPage />} />
        <Route
          path="/staff/shifts"
          element={
            <RoleGate staff>
              <StaffShiftsPage />
            </RoleGate>
          }
        />
        <Route
          path="/staff/clock"
          element={
            <RoleGate staff>
              <StaffClockPage />
            </RoleGate>
          }
        />
        <Route
          path="/staff/tasks"
          element={
            <RoleGate staff>
              <StaffTasksPage />
            </RoleGate>
          }
        />
        <Route
          path="/staff/chat"
          element={
            <RoleGate staff>
              <StaffChatPage />
            </RoleGate>
          }
        />
        <Route
          path="/staff/payroll"
          element={
            <RoleGate staff>
              <StaffPayrollPage />
            </RoleGate>
          }
        />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}
