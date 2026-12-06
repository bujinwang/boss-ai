import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CreditCard, Plug, ShieldCheck, Store, UserRound, Users } from 'lucide-react';
import { useSession } from '../../auth/session';
import { useActiveMembership, useAppStore } from '../../store/appStore';
import { EmptyState, PageHeader, Spinner, cls } from '../../components/ui';
import { BillingTab } from './BillingTab';
import { DataPrivacyTab } from './DataPrivacyTab';
import { IntegrationsTab } from './IntegrationsTab';
import { ProfileTab } from './ProfileTab';
import { StoresTab } from './StoresTab';
import { TeamTab } from './TeamTab';
import { ROLE_LABELS, SQUARE_OAUTH_ERRORS } from './shared';

type SettingsTab = 'profile' | 'team' | 'stores' | 'integrations' | 'billing' | 'privacy';

const TABS: { value: SettingsTab; label: string; icon: typeof UserRound }[] = [
  { value: 'profile', label: '个人', icon: UserRound },
  { value: 'team', label: '团队', icon: Users },
  { value: 'stores', label: '门店', icon: Store },
  { value: 'integrations', label: '集成', icon: Plug },
  { value: 'billing', label: '订阅', icon: CreditCard },
  { value: 'privacy', label: '数据', icon: ShieldCheck },
];

function isSettingsTab(value: string | null): value is SettingsTab {
  return (
    value === 'profile' ||
    value === 'team' ||
    value === 'stores' ||
    value === 'integrations' ||
    value === 'billing' ||
    value === 'privacy'
  );
}

export function SettingsPage() {
  const session = useSession();
  const membership = useActiveMembership(session);
  const showToast = useAppStore((s) => s.showToast);
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const activeTab: SettingsTab = isSettingsTab(tabParam) ? tabParam : 'profile';

  useEffect(() => {
    const checkout = searchParams.get('checkout');
    const square = searchParams.get('square');
    if (!checkout && !square) return;

    const next = new URLSearchParams(searchParams);
    if (checkout) {
      next.delete('checkout');
      next.set('tab', 'billing');
      if (checkout === 'success') {
        showToast('付款已完成，订阅状态稍后自动更新', 'success');
      } else if (checkout === 'cancel') {
        showToast('已取消结账');
      }
    }
    if (square) {
      next.delete('square');
      const reason = next.get('reason');
      next.delete('reason');
      next.set('tab', 'integrations');
      if (square === 'connected') {
        showToast('Square 已连接', 'success');
      } else if (square === 'error') {
        showToast(
          reason
            ? (SQUARE_OAUTH_ERRORS[reason] ?? `Square 连接失败（${reason}）`)
            : 'Square 连接失败，请重试',
          'danger',
        );
      }
    }
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, showToast]);

  const setTab = (nextTab: SettingsTab) => {
    const next = new URLSearchParams(searchParams);
    next.set('tab', nextTab);
    setSearchParams(next, { replace: true });
  };

  if (!session) return <Spinner label="正在加载账号…" />;

  if (!membership) {
    return (
      <EmptyState
        icon={<Users size={20} />}
        title="账号尚未加入组织"
        hint="请联系老板或管理员发送邀请后再试。"
      />
    );
  }

  return (
    <div>
      <PageHeader
        eyebrow="账号与组织"
        title="设置"
        subtitle={`${membership.organizationName} · ${ROLE_LABELS[membership.role]}`}
      />

      <div
        role="tablist"
        aria-label="设置分类"
        className="hide-scrollbar -mx-1 mb-5 flex gap-1.5 overflow-x-auto px-1 pb-1"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = tab.value === activeTab;
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              id={`settings-tab-${tab.value}`}
              aria-selected={active}
              aria-controls={`settings-panel-${tab.value}`}
              onClick={() => setTab(tab.value)}
              className={cls(
                'press inline-flex h-11 shrink-0 items-center gap-1.5 rounded-pill px-3.5 text-[12.5px] font-semibold transition-colors',
                active
                  ? 'bg-ink text-white shadow-sm'
                  : 'bg-white text-ink-3 shadow-sm hover:text-ink',
              )}
            >
              <Icon size={15} />
              {tab.label}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`settings-panel-${activeTab}`}
        aria-labelledby={`settings-tab-${activeTab}`}
      >
        {activeTab === 'profile' ? (
          <ProfileTab session={session} membership={membership} />
        ) : null}
        {activeTab === 'team' ? (
          <TeamTab session={session} membership={membership} />
        ) : null}
        {activeTab === 'stores' ? <StoresTab membership={membership} /> : null}
        {activeTab === 'integrations' ? (
          <IntegrationsTab membership={membership} />
        ) : null}
        {activeTab === 'billing' ? <BillingTab membership={membership} /> : null}
        {activeTab === 'privacy' ? (
          <DataPrivacyTab session={session} membership={membership} />
        ) : null}
      </div>
    </div>
  );
}
