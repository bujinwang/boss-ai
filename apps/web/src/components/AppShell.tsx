import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Mic,
  MoreHorizontal,
  ReceiptText,
  Settings,
  ShoppingBasket,
  Store,
  TrendingUp,
  UserRound,
  Wallet,
} from 'lucide-react';
import type { SessionResponse } from '@bossai/shared';
import { useActiveMembership, useAppStore } from '../store/appStore';
import { useLogout } from '../auth/session';
import { Button, Modal, Select, Toast, cls } from './ui';

interface NavItem {
  to: string;
  label: string;
  icon: typeof LayoutDashboard;
  end?: boolean;
}

const OWNER_NAV: NavItem[] = [
  { to: '/', label: '总览', icon: LayoutDashboard, end: true },
  { to: '/schedule', label: '排班', icon: CalendarDays },
  { to: '/procurement', label: '库存采购', icon: ShoppingBasket },
  { to: '/cash', label: '收银对账', icon: Wallet },
  { to: '/insights', label: '经营', icon: TrendingUp },
  { to: '/payroll', label: '工资税务', icon: ReceiptText },
  { to: '/stores', label: '门店', icon: Store },
  { to: '/settings', label: '设置', icon: Settings },
];

const STAFF_NAV: NavItem[] = [
  { to: '/staff/shifts', label: '我的班次', icon: CalendarDays },
  { to: '/staff/clock', label: '打卡', icon: ClipboardCheck },
  { to: '/staff/tasks', label: '任务', icon: ClipboardCheck },
  { to: '/staff/chat', label: '沟通', icon: MessageSquare },
  { to: '/staff/payroll', label: '工资', icon: Wallet },
  { to: '/settings', label: '设置', icon: Settings },
];

const MOBILE_PRIMARY: Record<'owner' | 'staff', NavItem[]> = {
  owner: [
    { to: '/', label: '总览', icon: LayoutDashboard, end: true },
    { to: '/schedule', label: '排班', icon: CalendarDays },
    { to: '/procurement', label: '进货', icon: ShoppingBasket },
    { to: '/cash', label: '收银', icon: Wallet },
  ],
  staff: [
    { to: '/staff/shifts', label: '班次', icon: CalendarDays },
    { to: '/staff/tasks', label: '任务', icon: ClipboardCheck },
    { to: '/staff/chat', label: '沟通', icon: MessageSquare },
    { to: '/staff/payroll', label: '工资', icon: Wallet },
  ],
};

function navClass(active: boolean) {
  return cls(
    'press flex items-center gap-2.5 rounded-[10px] px-3 py-2.5 text-[13.5px] font-semibold',
    active ? 'bg-brand-soft text-brand-deep' : 'text-ink-3 hover:bg-[#F7F6F3] hover:text-ink',
  );
}

export function AppShell({ session }: { session: SessionResponse }) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const membership = useActiveMembership(session);
  const activeStoreId = useAppStore((s) => s.activeStoreId);
  const setActiveStore = useAppStore((s) => s.setActiveStore);
  const setActiveOrg = useAppStore((s) => s.setActiveOrg);
  const toggleAssistant = useAppStore((s) => s.toggleAssistant);
  const toast = useAppStore((s) => s.toast);
  const clearToast = useAppStore((s) => s.clearToast);
  const logout = useLogout();
  const [menuOpen, setMenuOpen] = useState(false);

  if (!membership) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-md text-center">
          <h1 className="text-xl font-bold">账号还没有加入任何门店</h1>
          <p className="mt-2 text-sm text-ink-3">请联系老板或管理员发送邀请。</p>
          <Button className="mt-4" variant="ghost" onClick={() => void logout.mutateAsync()}>
            退出登录
          </Button>
        </div>
      </div>
    );
  }

  const staff = membership.role === 'staff';
  const navItems = staff ? STAFF_NAV : OWNER_NAV;
  const mobilePrimary = MOBILE_PRIMARY[staff ? 'staff' : 'owner'];
  const store =
    membership.stores.find((s) => s.id === activeStoreId) ?? membership.stores[0] ?? null;

  const changeStore = (storeId: string) => {
    setActiveStore(storeId);
    queryClient.clear();
    void queryClient.invalidateQueries();
  };

  const changeOrg = (organizationId: string) => {
    const next = session.memberships.find((m) => m.organizationId === organizationId);
    if (!next) return;
    setActiveOrg(organizationId);
    setActiveStore(next.storeId ?? next.stores[0]?.id ?? null);
    queryClient.clear();
    void queryClient.invalidateQueries();
  };

  const moreItems = navItems.filter(
    (item) => !mobilePrimary.some((primary) => primary.to === item.to),
  );

  return (
    <div className="min-h-screen bg-bg lg:grid lg:grid-cols-[236px_1fr]">
      <aside className="hidden border-r border-line bg-white lg:flex lg:h-screen lg:flex-col lg:sticky lg:top-0">
        <div className="flex items-center gap-2.5 px-5 py-5">
          <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-brand text-lg font-bold text-white shadow-float">
            掌
          </span>
          <div>
            <div className="text-[15px] font-bold leading-5 text-ink">掌柜 AI</div>
            <div className="text-[10.5px] text-ink-3">餐饮经营助手</div>
          </div>
        </div>
        {session.memberships.length > 1 ? (
          <div className="px-3 pb-3">
            <label
              htmlFor="org-switcher"
              className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-ink-3"
            >
              组织
            </label>
            <Select
              id="org-switcher"
              value={membership.organizationId}
              onChange={(e) => changeOrg(e.target.value)}
              className="h-10 py-0 text-[12.5px]"
            >
              {session.memberships.map((m) => (
                <option key={m.organizationId} value={m.organizationId}>
                  {m.organizationName}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        <nav className="flex-1 space-y-1 px-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = item.end
              ? location.pathname === item.to
              : location.pathname.startsWith(item.to);
            return (
              <NavLink key={item.to} to={item.to} end={item.end} className={navClass(active)}>
                <Icon size={17} />
                {item.label}
              </NavLink>
            );
          })}
        </nav>
        <div className="border-t border-line p-3">
          <div className="flex items-center gap-2 rounded-[10px] px-2 py-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F1F0EC] text-[12px] font-bold text-ink">
              {session.user.name.slice(0, 1)}
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12.5px] font-semibold text-ink">{session.user.name}</div>
              <div className="truncate text-[10px] text-ink-3">
                {membership.role === 'owner' ? '老板' : membership.role === 'manager' ? '店长' : '员工'}
              </div>
            </div>
            <button
              type="button"
              aria-label="退出登录"
              onClick={() => void logout.mutateAsync()}
              className="press flex h-8 w-8 items-center justify-center rounded-full text-ink-3 hover:bg-[#F1F0EC]"
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      <div className="flex min-h-screen flex-col">
        <header className="sticky top-0 z-30 border-b border-line bg-bg/90 backdrop-blur">
          <div className="mx-auto flex h-16 w-full max-w-6xl items-center gap-2 px-4 sm:px-6">
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              aria-label="打开菜单"
              className="press flex h-10 w-10 items-center justify-center rounded-full bg-white text-ink shadow-sm lg:hidden"
            >
              <Menu size={19} />
            </button>
            <div className="mr-1 flex items-center gap-2 lg:hidden">
              <span className="flex h-8 w-8 items-center justify-center rounded-[10px] bg-brand text-sm font-bold text-white">
                掌
              </span>
            </div>
            <div className="min-w-0 flex-1">
              {membership.stores.length > 1 ? (
                <div className="relative inline-flex h-10 max-w-[220px] items-center rounded-pill border border-line bg-white pl-3 pr-8 text-[12.5px] font-semibold text-ink shadow-sm">
                  <Store size={14} className="mr-1.5 shrink-0 text-brand-deep" />
                  <Select
                    value={store?.id ?? ''}
                    onChange={(e) => changeStore(e.target.value)}
                    aria-label="切换门店"
                    className="h-10 max-w-[180px] border-0 bg-transparent px-0 py-0 pr-0 text-[12.5px] font-semibold shadow-none focus:border-0"
                  >
                    {membership.stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.shortName}
                      </option>
                    ))}
                  </Select>
                  <ChevronDown
                    size={13}
                    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-3"
                  />
                </div>
              ) : (
                <span className="inline-flex h-9 items-center gap-1.5 rounded-pill bg-white px-3 text-[12.5px] font-semibold text-ink shadow-sm">
                  <Store size={14} className="text-brand-deep" />
                  {store?.shortName ?? '未选择门店'}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={toggleAssistant}
              aria-label="问掌柜"
              className="press flex h-10 items-center gap-1.5 rounded-pill bg-brand px-3.5 text-[12.5px] font-semibold text-white shadow-float"
            >
              <Mic size={15} />
              <span className="hidden sm:inline">问掌柜</span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/settings')}
              aria-label="账号设置"
              className="press hidden h-10 w-10 items-center justify-center rounded-full bg-white text-ink-3 shadow-sm sm:flex"
            >
              <UserRound size={17} />
            </button>
          </div>
        </header>

        <main className="flex-1">
          <div className="page-container">
            <Outlet />
          </div>
        </main>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        <div className="flex h-16 items-stretch justify-around">
          {mobilePrimary.map((item) => {
            const Icon = item.icon;
            const active = item.end
              ? location.pathname === item.to
              : location.pathname.startsWith(item.to);
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={cls(
                  'press flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5',
                  active ? 'text-brand-deep' : 'text-ink-3',
                )}
              >
                <Icon size={19} strokeWidth={active ? 2.4 : 1.9} />
                <span className="text-[10px] font-medium">{item.label}</span>
              </NavLink>
            );
          })}
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            className="press flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 text-ink-3"
          >
            <MoreHorizontal size={19} />
            <span className="text-[10px] font-medium">更多</span>
          </button>
        </div>
      </nav>

      <Modal open={menuOpen} onClose={() => setMenuOpen(false)} title="菜单">
        {session.memberships.length > 1 ? (
          <div className="mb-3">
            <label
              htmlFor="org-switcher-mobile"
              className="mb-1 block text-[11px] font-semibold text-ink-3"
            >
              组织
            </label>
            <Select
              id="org-switcher-mobile"
              value={membership.organizationId}
              onChange={(e) => {
                changeOrg(e.target.value);
                setMenuOpen(false);
              }}
              className="h-11"
            >
              {session.memberships.map((m) => (
                <option key={m.organizationId} value={m.organizationId}>
                  {m.organizationName}
                </option>
              ))}
            </Select>
          </div>
        ) : null}
        <div className="space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = item.end
              ? location.pathname === item.to
              : location.pathname.startsWith(item.to);
            return (
              <button
                key={item.to}
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  navigate(item.to);
                }}
                className={cls(navClass(active), 'w-full text-left')}
              >
                <Icon size={17} />
                {item.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => {
              setMenuOpen(false);
              toggleAssistant();
            }}
            className={cls(navClass(false), 'w-full text-left')}
          >
            <Mic size={17} />
            问掌柜
          </button>
          <button
            type="button"
            onClick={() => void logout.mutateAsync()}
            className={cls(navClass(false), 'w-full text-left text-danger')}
          >
            <LogOut size={17} />
            退出登录
          </button>
        </div>
        <div className="mt-4 flex items-center gap-2 rounded-[12px] bg-[#FBFAF8] p-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-[12px] font-bold">
            {session.user.name.slice(0, 1)}
          </span>
          <div className="min-w-0">
            <div className="truncate text-[12.5px] font-semibold">{session.user.name}</div>
            <div className="truncate text-[10.5px] text-ink-3">
              {membership.organizationName} ·{' '}
              {membership.role === 'owner' ? '老板' : membership.role === 'manager' ? '店长' : '员工'}
            </div>
          </div>
        </div>
        {moreItems.length > 0 ? (
          <p className="mt-3 text-[10.5px] text-ink-3">其他页面可在桌面端侧边栏访问。</p>
        ) : null}
      </Modal>

      {toast ? <Toast message={toast.message} tone={toast.tone} onClose={clearToast} /> : null}
    </div>
  );
}
