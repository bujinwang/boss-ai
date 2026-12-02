import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  CheckCircle2,
  Clock,
  Link2,
  Plug,
  RefreshCw,
  Unplug,
} from 'lucide-react';
import type { Integration, Membership } from '@bossai/shared';
import { api, errorMessage } from '../../lib/api';
import { useAppStore } from '../../store/appStore';
import { formatDateTime, monthRange, todayIso } from '../../lib/format';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  IconBadge,
  Input,
  Modal,
  Pill,
  SectionTitle,
  Spinner,
} from '../../components/ui';
import { FormAlert, NotConfiguredNotice } from './ConfigNotice';
import {
  SQUARE_CONFIG_ENV,
  SQUARE_ENCRYPTION_ENV,
  integrationStatusLabel,
  integrationStatusTone,
  isNotConfigured,
  squareConnectUrl,
  zodFieldErrors,
  type IntegrationsResponse,
  type SyncResponse,
} from './shared';

const syncSchema = z
  .object({
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '请选择开始日期'),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '请选择结束日期'),
  })
  .refine((values) => values.from <= values.to, {
    message: '开始日期不能晚于结束日期',
    path: ['to'],
  });

export function IntegrationsTab({ membership }: { membership: Membership }) {
  const activeStoreId = useAppStore((s) => s.activeStoreId);
  const showToast = useAppStore((s) => s.showToast);
  const canManage = membership.role === 'owner' || membership.role === 'manager';
  const organizationId = membership.organizationId;

  const integrationsQuery = useQuery({
    queryKey: ['integrations', organizationId],
    queryFn: () => api<IntegrationsResponse>('/integrations'),
  });

  const [syncOpen, setSyncOpen] = useState(false);

  if (integrationsQuery.isLoading) return <Spinner label="正在加载集成状态…" />;
  if (integrationsQuery.isError) {
    return (
      <ErrorState
        message={errorMessage(integrationsQuery.error)}
        onRetry={() => void integrationsQuery.refetch()}
      />
    );
  }

  const integrationsData = integrationsQuery.data;
  if (!integrationsData) return <Spinner label="正在加载集成状态…" />;
  const integrations = integrationsData.integrations;
  const activeStore =
    membership.stores.find((store) => store.id === activeStoreId) ??
    membership.stores[0] ??
    null;
  const storeId = activeStoreId ?? activeStore?.id ?? null;
  const activeIntegration =
    integrations.find(
      (integration) => integration.provider === 'square' && integration.storeId === storeId,
    ) ?? null;

  const connect = () => {
    if (!storeId) {
      showToast('请先在顶部选择门店', 'danger');
      return;
    }
    window.location.assign(squareConnectUrl(storeId, membership.organizationId));
  };

  if (membership.stores.length === 0) {
    return (
      <EmptyState
        icon={<Unplug size={20} />}
        title="没有可访问的门店"
        hint="请先让老板为你分配门店，再连接支付集成。"
      />
    );
  }

  const squaredForStore = (targetStoreId: string): Integration | null =>
    integrations.find(
      (integration) =>
        integration.provider === 'square' && integration.storeId === targetStoreId,
    ) ?? null;

  return (
    <div className="space-y-5">
      <SectionTitle
        title="集成"
        hint="连接支付与销售数据源。凭证仅保存在服务端，前端不会显示密钥。"
      />

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-3">
            <IconBadge tone="info">
              <Plug size={18} />
            </IconBadge>
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-ink">Square</h3>
              <p className="mt-0.5 text-[11.5px] leading-5 text-ink-3">
                同步 Square 的刷卡与现金销售到收银对账。
              </p>
            </div>
          </div>
          <Pill tone={activeIntegration ? integrationStatusTone(activeIntegration.status) : 'default'}>
            {activeIntegration ? integrationStatusLabel(activeIntegration.status) : '未连接'}
          </Pill>
        </div>

        <div className="mt-4 grid gap-x-5 gap-y-2 text-[12px] sm:grid-cols-2">
          <div className="flex items-baseline justify-between gap-3 border-b border-line/60 py-1.5">
            <span className="text-ink-3">门店</span>
            <span className="min-w-0 truncate font-medium text-ink">
              {activeStore?.name ?? '未选择'}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-3 border-b border-line/60 py-1.5">
            <span className="text-ink-3">连接时间</span>
            <span className="font-medium text-ink">
              {activeIntegration?.connectedAt
                ? formatDateTime(activeIntegration.connectedAt)
                : '—'}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-3 border-b border-line/60 py-1.5">
            <span className="text-ink-3">最近同步</span>
            <span className="font-medium text-ink">
              {activeIntegration?.lastSyncAt
                ? formatDateTime(activeIntegration.lastSyncAt)
                : '尚未同步'}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-3 border-b border-line/60 py-1.5">
            <span className="text-ink-3">同步范围</span>
            <span className="font-medium text-ink">按日期区间</span>
          </div>
        </div>

        {activeIntegration?.lastError ? (
          <div className="mt-3 rounded-[10px] bg-[#FDECEC] px-3 py-2.5 text-[11.5px] leading-5 text-danger">
            最近错误：{activeIntegration.lastError}
          </div>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          {canManage ? (
            <>
              <Button onClick={connect} disabled={!storeId}>
                <Link2 size={15} />
                {activeIntegration?.status === 'connected' ? '重新连接 Square' : '连接 Square'}
              </Button>
              <Button
                variant="ghost"
                onClick={() => setSyncOpen(true)}
                disabled={!activeIntegration || activeIntegration.status === 'disconnected'}
                title={!activeIntegration ? '请先连接 Square' : undefined}
              >
                <RefreshCw size={15} /> 同步数据
              </Button>
            </>
          ) : (
            <p className="text-[12px] text-ink-3">连接与同步由老板或店长操作。</p>
          )}
        </div>
        {canManage ? (
          <p className="mt-2 text-[10.5px] leading-4 text-ink-3">
            连接会整页跳转到 Square 授权页，授权完成后自动返回设置页。
          </p>
        ) : null}

        <details className="mt-3 rounded-[11px] border border-line bg-[#FBFAF8] p-3 text-[11.5px] leading-5 text-ink-3">
          <summary className="cursor-pointer font-semibold text-ink">
            连接或同步时提示 503 未配置？
          </summary>
          <div className="mt-2 space-y-1">
            <p>
              请让服务端配置 <code className="font-mono text-[11px]">SQUARE_CLIENT_ID</code> 与{' '}
              <code className="font-mono text-[11px]">SQUARE_CLIENT_SECRET</code>；连接还需配置{' '}
              <code className="font-mono text-[11px]">{SQUARE_ENCRYPTION_ENV}</code>
              （base64 编码的 32 字节密钥）。
            </p>
            <p>配置后重启 API，再回到本页重试。前端不会接触或存储 Square 密钥。</p>
          </div>
        </details>
      </Card>

      <Card>
        <SectionTitle
          title="各门店状态"
          hint="在顶部切换当前门店后，可单独连接或同步该门店。"
        />
        <div>
          {membership.stores.map((store) => {
            const integration = squaredForStore(store.id);
            return (
              <div
                key={store.id}
                className="flex flex-col gap-2 border-b border-line/70 py-3 first:pt-0 last:border-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#F1F0EC] text-ink-3">
                    {integration?.status === 'connected' ? (
                      <CheckCircle2 size={15} className="text-success" />
                    ) : (
                      <Clock size={15} />
                    )}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-semibold text-ink">
                      {store.name}
                    </div>
                    <div className="text-[10.5px] text-ink-3">
                      {integration?.lastSyncAt
                        ? `最近同步 ${formatDateTime(integration.lastSyncAt)}`
                        : '尚未同步'}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Pill tone={integration ? integrationStatusTone(integration.status) : 'default'}>
                    {integration ? integrationStatusLabel(integration.status) : '未连接'}
                  </Pill>
                  {integration?.lastError ? (
                    <span className="max-w-[240px] truncate text-[10.5px] text-danger">
                      {integration.lastError}
                    </span>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </Card>

      <p className="text-[11.5px] leading-5 text-ink-3">
        Stripe 订阅与发票状态在「订阅」标签页查看。
      </p>

      {syncOpen ? (
        <SyncModal
          storeId={storeId}
          storeName={activeStore?.name ?? '当前门店'}
          onClose={() => setSyncOpen(false)}
        />
      ) : null}
    </div>
  );
}

function SyncModal({
  storeId,
  storeName,
  onClose,
}: {
  storeId: string | null;
  storeName: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const showToast = useAppStore((s) => s.showToast);
  const month = monthRange();
  const [from, setFrom] = useState(month.from);
  const [to, setTo] = useState(todayIso());
  const [errors, setErrors] = useState<Record<string, string>>({});

  const syncMutation = useMutation({
    mutationFn: (body: { storeId: string; from: string; to: string }) =>
      api<SyncResponse>('/integrations/square/sync', { method: 'POST', body }),
    onSuccess: (data) => {
      showToast(`已同步 ${data.imported} 笔销售记录`, 'success');
      void queryClient.invalidateQueries();
      onClose();
    },
  });

  const submit = () => {
    if (!storeId) return;
    const parsed = syncSchema.safeParse({ from, to });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    syncMutation.mutate({ storeId, from: parsed.data.from, to: parsed.data.to });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="同步 Square 数据"
      footer={
        <div className="flex gap-2.5">
          <Button variant="ghost" size="lg" className="flex-1" onClick={onClose}>
            取消
          </Button>
          <Button
            size="lg"
            className="flex-1"
            loading={syncMutation.isPending}
            disabled={!storeId}
            onClick={submit}
          >
            开始同步
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="rounded-[12px] bg-[#FBFAF8] px-3.5 py-2.5 text-[12px] leading-5 text-ink-3">
          门店：<span className="font-medium text-ink">{storeName}</span>。同步会按日期区间拉取
          Square 付款并写入收银记录，重复记录会更新而不是重复插入。
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="开始日期" error={errors.from}>
            <Input
              type="date"
              value={from}
              max={to || undefined}
              onChange={(event) => setFrom(event.target.value)}
            />
          </Field>
          <Field label="结束日期" error={errors.to}>
            <Input
              type="date"
              value={to}
              min={from || undefined}
              max={todayIso()}
              onChange={(event) => setTo(event.target.value)}
            />
          </Field>
        </div>
        {syncMutation.isError ? (
          isNotConfigured(syncMutation.error) ? (
            <NotConfiguredNotice
              feature="Square 集成"
              env={SQUARE_CONFIG_ENV}
              hint={
                <>
                  连接 Square 还需要 <code className="font-mono">{SQUARE_ENCRYPTION_ENV}</code>
                  （base64 编码的 32 字节密钥）。配置后重启 API。
                </>
              }
            />
          ) : (
            <FormAlert message={errorMessage(syncMutation.error)} />
          )
        ) : null}
      </div>
    </Modal>
  );
}
