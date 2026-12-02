import { NavLink } from 'react-router-dom';
import {
  CalendarDays,
  ClipboardCheck,
  Home,
  MessagesSquare,
  ShoppingBasket,
  Store as StoreIcon,
  UserRound,
  Wallet,
  WalletCards,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';

interface TabItem {
  to: string;
  label: string;
  icon: typeof Home;
  end?: boolean;
}

const BOSS_TABS: TabItem[] = [
  { to: '/', label: '首页', icon: Home, end: true },
  { to: '/schedule', label: '排班', icon: CalendarDays },
  { to: '/procurement', label: '进货', icon: ShoppingBasket },
  { to: '/cash', label: '收银', icon: Wallet },
  { to: '/stores', label: '我的店', icon: StoreIcon },
];

const STAFF_TABS: TabItem[] = [
  { to: '/staff/shifts', label: '班次', icon: CalendarDays },
  { to: '/staff/tasks', label: '任务', icon: ClipboardCheck },
  { to: '/staff/chat', label: '沟通', icon: MessagesSquare },
  { to: '/staff/payroll', label: '工资', icon: WalletCards },
  { to: '/profile', label: '我的', icon: UserRound },
];

export function TabBar() {
  const role = useAppStore((s) => s.role);
  const tabs = role === 'staff' ? STAFF_TABS : BOSS_TABS;

  return (
    <nav className="relative z-20 shrink-0 border-t border-line bg-white/95 pb-4 pt-1 backdrop-blur">
      <div className="flex items-stretch justify-around">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <NavLink
              key={tab.to}
              to={tab.to}
              end={tab.end}
              className={({ isActive }) =>
                `press flex min-w-[56px] flex-col items-center gap-0.5 rounded-[12px] px-2 pb-1 pt-1.5 ${
                  isActive ? 'text-brand-deep' : 'text-ink-3'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <span
                    className={`flex h-7 w-9 items-center justify-center rounded-[9px] ${
                      isActive ? 'bg-brand-soft' : ''
                    }`}
                  >
                    <Icon size={19} strokeWidth={isActive ? 2.4 : 1.9} />
                  </span>
                  <span className="text-[10px] font-medium leading-3">{tab.label}</span>
                </>
              )}
            </NavLink>
          );
        })}
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-1.5 flex justify-center">
        <span className="h-[4px] w-[104px] rounded-full bg-ink/80" />
      </div>
    </nav>
  );
}
