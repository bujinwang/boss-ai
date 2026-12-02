import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { CreditCard } from 'lucide-react';
import type { BillingInterval, Membership } from '@bossai/shared';
import { api, errorMessage } from '../../lib/api';
import { formatCad, formatDateTime } from '../../lib/format';
import {
  Button,
  Card,
  ConfirmDialog,
  ErrorState,
  IconBadge,
  Pill,
  SectionTitle,
  Segmented,
  Spinner,
  Stat,
} from '../../components/ui';
import { FormAlert, NotConfiguredNotice } from './ConfigNotice';
import {
  BILLING_INTERVAL_LABELS,
  MONTHLY_PRICE_PER_STORE_CENTS,
  PLAN_LABELS,
  STRIPE_CONFIG_ENV,
  SUBSCRIPTION_STATUS_LABELS,
  isNotConfigured,
  trialDaysLeft,
  type RedirectResponse,
} from './shared';

export function BillingTab({ membership }: { membership: Membership }) {
  if (membership.role !== 'owner') {
    return (
      <Card>
        <div className="flex items-start gap-3">
          <IconBadge tone="info">
            <CreditCard size={18} />
          </IconBadge>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-bold text-ink">订阅由老板管理</h3>
              <Pill tone="info">{PLAN_LABELS[membership.plan]}</Pill>
            </div>
            <p className="mt-1 text-[12px] leading-5 text-ink-3">
              当前组织套餐为{PLAN_LABELS[membership.plan]}。升级、付款、发票与订阅门户仅老板账号可操作。
            </p>
          </div>
        </div>
      </Card>
    );
  }

  return <OwnerBilling membership={membership} />;
}

function OwnerBilling({ membership }: { membership: Membership }) {
  const organizationId = membership.organizationId;
  const billingQuery = useQuery({
    queryKey: ['billing', organizationId],
    queryFn: () =>
      api<{
        plan: Membership['plan'];
        trialEndsAt: string | null;
        stripeCustomerId: string | null;
        subscriptionStatus: string | null;
        storeCount: number;
        monthlyTotalCents: number;
      }>('/billing'),
  });

  const [interval, setInterval] = useState<BillingInterval>('monthly');
  const [confirmOpen, setConfirmOpen] = useState(false);

  const checkoutMutation = useMutation({
    mutationFn: (value: BillingInterval) =>
      api<RedirectResponse>('/billing/checkout', {
        method: 'POST',
        body: {
          interval: value,
          successUrl: `${window.location.origin}/settings?checkout=success`,
          cancelUrl: `${window.location.origin}/settings?checkout=cancel`,
        },
      }),
    onSuccess: (data) => {
      window.location.assign(data.url);
    },
  });

  const portalMutation = useMutation({
    mutationFn: () => api<RedirectResponse>('/billing/portal', { method: 'POST' }),
    onSuccess: (data) => {
      window.location.assign(data.url);
    },
  });

  if (billingQuery.isLoading) return <Spinner label="正在加载订阅信息…" />;
  if (billingQuery.isError) {
    return (
      <ErrorState
        message={errorMessage(billingQuery.error)}
        onRetry={() => void billingQuery.refetch()}
      />
    );
  }

  const billing = billingQuery.data;
  if (!billing) return <Spinner label="正在加载订阅信息…" />;
  const daysLeft = trialDaysLeft(billing.trialEndsAt);
  const statusLabel = billing.subscriptionStatus
    ? (SUBSCRIPTION_STATUS_LABELS[billing.subscriptionStatus] ?? billing.subscriptionStatus)
    : '未订阅';
  const trialValue =
    billing.plan === 'pro'
      ? '已升级'
      : billing.trialEndsAt
        ? daysLeft !== null && daysLeft > 0
          ? `${daysLeft} 天`
          : '已结束'
        : '—';
  const trialHint = billing.trialEndsAt
    ? `结束于 ${formatDateTime(billing.trialEndsAt)}`
    : undefined;

  const configError =
    isNotConfigured(checkoutMutation.error) || isNotConfigured(portalMutation.error);
  const otherError =
    checkoutMutation.isError && !isNotConfigured(checkoutMutation.error)
      ? errorMessage(checkoutMutation.error)
      : portalMutation.isError && !isNotConfigured(portalMutation.error)
        ? errorMessage(portalMutation.error)
        : null;

  return (
    <div className="space-y-5">
      {configError ? (
        <NotConfiguredNotice
          feature="Stripe 账单"
          env={STRIPE_CONFIG_ENV}
          hint="按月与按年结账分别需要对应的价格 ID；Webhook 还需要 STRIPE_WEBHOOK_SECRET。配置后重启 API 再重试。"
        />
      ) : null}
      {otherError ? <FormAlert message={otherError} /> : null}

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <IconBadge tone="info">
              <CreditCard size={18} />
            </IconBadge>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[15px] font-bold text-ink">订阅与账单</h3>
                <Pill
                  tone={
                    billing.plan === 'pro'
                      ? 'success'
                      : billing.plan === 'suspended'
                        ? 'danger'
                        : 'info'
                  }
                >
                  {PLAN_LABELS[billing.plan]}
                </Pill>
                <Pill tone={billing.subscriptionStatus === 'active' ? 'success' : 'default'}>
                  {statusLabel}
                </Pill>
              </div>
              <p className="mt-1 text-[11.5px] leading-5 text-ink-3">
                订阅按门店数量计费，付款通过 Stripe 完成。
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            onClick={() => portalMutation.mutate()}
            loading={portalMutation.isPending}
            disabled={!billing.stripeCustomerId}
            title={billing.stripeCustomerId ? undefined : '完成首次结账后可管理订阅'}
          >
            管理订阅与发票
          </Button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="当前套餐" value={PLAN_LABELS[billing.plan]} />
          <Stat label="试用剩余" value={trialValue} hint={trialHint} />
          <Stat label="门店数" value={`${billing.storeCount} 家`} />
          <Stat
            label="按月合计"
            value={formatCad(billing.monthlyTotalCents)}
            hint={`${formatCad(MONTHLY_PRICE_PER_STORE_CENTS, { decimals: false })}/门店/月`}
          />
        </div>

        {!billing.stripeCustomerId ? (
          <p className="mt-3 text-[11px] leading-5 text-ink-3">
            尚未创建 Stripe 客户；完成首次结账后即可使用订阅门户管理付款方式与发票。
          </p>
        ) : null}
      </Card>

      <Card>
        <SectionTitle
          title="升级专业版"
          hint="按门店数量计费，门店增减会自动反映在月费合计中。"
        />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 text-[12.5px] leading-5 text-ink-3">
            <div className="text-[14px] font-semibold text-ink">
              专业版 · {formatCad(MONTHLY_PRICE_PER_STORE_CENTS, { decimals: false })} / 门店 / 月
            </div>
            <p className="mt-0.5">按月或按年通过 Stripe 结账；年付总额以 Stripe 页面为准。</p>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
            <Segmented
              options={[
                { value: 'monthly', label: '按月' },
                { value: 'annual', label: '按年' },
              ]}
              value={interval}
              onChange={setInterval}
              className="w-full sm:w-44"
            />
            <Button
              onClick={() => {
                checkoutMutation.reset();
                setConfirmOpen(true);
              }}
            >
              <CreditCard size={15} />
              {billing.plan === 'pro' ? '续费或变更方案' : '升级到专业版'}
            </Button>
          </div>
        </div>
      </Card>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={() => {
          void checkoutMutation
            .mutateAsync(interval)
            .catch(() => undefined)
            .finally(() => setConfirmOpen(false));
        }}
        title="确认升级订阅"
        description={
          <>
            将通过 Stripe 结账页完成{BILLING_INTERVAL_LABELS[interval]}付款。
            {interval === 'monthly'
              ? ` 当前 ${billing.storeCount} 家门店，合计 ${formatCad(billing.monthlyTotalCents)}/月。`
              : ' 年付总额以 Stripe 结账页显示为准。'}
            付款完成后订阅状态会自动更新。
          </>
        }
        confirmLabel="前往结账"
        loading={checkoutMutation.isPending}
      />
    </div>
  );
}
