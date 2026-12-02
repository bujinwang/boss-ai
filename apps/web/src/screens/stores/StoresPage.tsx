import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import {
  Building2,
  CheckCircle2,
  Clock,
  MapPin,
  Pencil,
  Plus,
  Settings,
  Store as StoreIcon,
} from 'lucide-react';
import type { Store as StoreRecord } from '@bossai/shared';
import { sessionKey, useSession } from '../../auth/session';
import { useActiveMembership, useAppStore } from '../../store/appStore';
import { api, errorMessage } from '../../lib/api';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  IconBadge,
  Input,
  Modal,
  PageHeader,
  Pill,
  Spinner,
  cls,
} from '../../components/ui';

interface StoresEnvelope {
  stores: StoreRecord[];
}

interface StorePayload {
  name: string;
  shortName: string;
  timezone: string;
  address?: {
    line1?: string;
    city: string;
    province: string;
    postalCode?: string;
    country: string;
  };
}

const storeFormSchema = z.object({
  name: z.string().trim().min(1, '请输入门店名称').max(120, '名称最多 120 字'),
  shortName: z.string().trim().min(1, '请输入门店简称').max(40, '简称最多 40 字'),
  timezone: z.string().trim().min(1, '请输入时区').max(64, '时区最多 64 字符'),
  city: z.string().trim().max(120, '城市最多 120 字'),
  line1: z.string().trim().max(200, '地址最多 200 字'),
  province: z.string().trim().max(2, '省份请使用 2 位代码'),
  postalCode: z.string().trim().max(20, '邮编最多 20 字符'),
});

type StoreFormValues = z.infer<typeof storeFormSchema>;

const EMPTY_VALUES: StoreFormValues = {
  name: '',
  shortName: '',
  timezone: 'America/Edmonton',
  city: '',
  line1: '',
  province: 'AB',
  postalCode: '',
};

function valuesFromStore(store: StoreRecord | null): StoreFormValues {
  if (!store) return { ...EMPTY_VALUES };
  return {
    name: store.name,
    shortName: store.shortName,
    timezone: store.timezone,
    city: store.address?.city ?? store.city ?? '',
    line1: store.address?.line1 ?? '',
    province: store.address?.province ?? 'AB',
    postalCode: store.address?.postalCode ?? '',
  };
}

function buildPayload(values: StoreFormValues): StorePayload {
  const city = values.city.trim();
  return {
    name: values.name.trim(),
    shortName: values.shortName.trim(),
    timezone: values.timezone.trim(),
    ...(city
      ? {
          address: {
            city,
            province: (values.province.trim() || 'AB').toUpperCase(),
            country: 'CA',
            ...(values.line1.trim() ? { line1: values.line1.trim() } : {}),
            ...(values.postalCode.trim() ? { postalCode: values.postalCode.trim() } : {}),
          },
        }
      : {}),
  };
}

function StoreFormModal({
  open,
  mode,
  store,
  submitting,
  error,
  onClose,
  onSubmit,
}: {
  open: boolean;
  mode: 'create' | 'edit';
  store: StoreRecord | null;
  submitting: boolean;
  error: string | null;
  onClose: () => void;
  onSubmit: (values: StoreFormValues) => void;
}) {
  const formId = 'store-form';
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<StoreFormValues>({
    resolver: zodResolver(storeFormSchema),
    defaultValues: EMPTY_VALUES,
  });

  useEffect(() => {
    if (open) reset(valuesFromStore(store));
  }, [open, store, reset]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={mode === 'create' ? '新建门店' : '编辑门店'}
      footer={
        <div className="flex gap-2.5">
          <Button variant="ghost" size="lg" className="flex-1" onClick={onClose}>
            取消
          </Button>
          <Button
            type="submit"
            form={formId}
            size="lg"
            className="flex-1"
            loading={submitting}
          >
            {mode === 'create' ? '创建门店' : '保存修改'}
          </Button>
        </div>
      }
    >
      <form id={formId} onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        {error ? (
          <div className="rounded-[11px] bg-[#FDECEC] px-3 py-2.5 text-[12px] leading-5 text-danger">
            {error}
          </div>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="门店名称" error={errors.name?.message}>
            <Input placeholder="市中心店" {...register('name')} />
          </Field>
          <Field label="门店简称" hint="显示在页面顶部" error={errors.shortName?.message}>
            <Input placeholder="市中心" {...register('shortName')} />
          </Field>
        </div>
        <Field
          label="时区"
          hint="IANA 格式，如 America/Edmonton"
          error={errors.timezone?.message}
        >
          <Input placeholder="America/Edmonton" {...register('timezone')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="城市"
            hint={mode === 'edit' ? '留空则保留原地址' : '可选'}
            error={errors.city?.message}
          >
            <Input placeholder="Edmonton" {...register('city')} />
          </Field>
          <Field label="省份" hint="2 位代码，如 AB" error={errors.province?.message}>
            <Input placeholder="AB" {...register('province')} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="街道地址" hint="可选" error={errors.line1?.message}>
            <Input placeholder="10200 Jasper Ave" {...register('line1')} />
          </Field>
          <Field label="邮编" hint="可选" error={errors.postalCode?.message}>
            <Input placeholder="T5J 1P9" {...register('postalCode')} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

function StoreCard({
  store,
  active,
  canEdit,
  onEdit,
  onSwitch,
}: {
  store: StoreRecord;
  active: boolean;
  canEdit: boolean;
  onEdit: () => void;
  onSwitch: () => void;
}) {
  const addressLine = [store.address?.line1, store.address?.province, store.address?.postalCode]
    .filter(Boolean)
    .join(' · ');

  return (
    <Card className={cls('flex h-full flex-col gap-3', active && 'ring-2 ring-brand/40')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="truncate text-[16px] font-bold text-ink">{store.name}</h3>
            {active ? <Pill tone="success">当前门店</Pill> : null}
          </div>
          <p className="mt-0.5 text-[11.5px] text-ink-3">简称 {store.shortName}</p>
        </div>
        {canEdit ? (
          <Button
            variant="ghost"
            size="md"
            aria-label={`编辑${store.name}`}
            onClick={onEdit}
            className="shrink-0"
          >
            <Pencil size={14} />
          </Button>
        ) : null}
      </div>

      <dl className="space-y-1.5 text-[12.5px] text-ink-3">
        <div className="flex items-center gap-1.5">
          <MapPin size={13} className="shrink-0" />
          <span className="truncate">{store.city || '未填写城市'}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <Clock size={13} className="shrink-0" />
          <span className="truncate">{store.timezone}</span>
        </div>
        {addressLine ? (
          <div className="flex items-start gap-1.5">
            <Building2 size={13} className="mt-0.5 shrink-0" />
            <span className="break-words">{addressLine}</span>
          </div>
        ) : null}
      </dl>

      <div className="mt-auto pt-1">
        {active ? (
          <Button variant="ghost" size="md" className="w-full" disabled>
            <CheckCircle2 size={14} className="text-success" />
            当前正在使用
          </Button>
        ) : (
          <Button variant="soft" size="md" className="w-full" onClick={onSwitch}>
            切换到此门店
          </Button>
        )}
      </div>
    </Card>
  );
}

export function StoresPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useSession();
  const membership = useActiveMembership(session);
  const activeStoreId = useAppStore((s) => s.activeStoreId);
  const setActiveStore = useAppStore((s) => s.setActiveStore);
  const showToast = useAppStore((s) => s.showToast);

  const isOwner = membership?.role === 'owner';
  const canManage = isOwner || membership?.role === 'manager';
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<StoreRecord | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const storesQuery = useQuery({
    queryKey: ['stores', membership?.organizationId ?? 'none'],
    queryFn: () => api<StoresEnvelope>('/stores'),
    enabled: Boolean(session),
  });

  const createMutation = useMutation({
    mutationFn: (payload: StorePayload) =>
      api<{ store: StoreRecord }>('/stores', { method: 'POST', body: payload }),
    onSuccess: () => {
      showToast('门店已创建', 'success');
      setCreateOpen(false);
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: ['stores'] });
      void queryClient.invalidateQueries({ queryKey: sessionKey });
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  const editMutation = useMutation({
    mutationFn: ({ storeId, payload }: { storeId: string; payload: StorePayload }) =>
      api<{ ok: true }>(`/stores/${storeId}`, { method: 'PATCH', body: payload }),
    onSuccess: () => {
      showToast('门店信息已更新', 'success');
      setEditTarget(null);
      setFormError(null);
      void queryClient.invalidateQueries({ queryKey: ['stores'] });
      void queryClient.invalidateQueries({ queryKey: sessionKey });
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  const stores = storesQuery.data?.stores ?? [];
  const currentStore = stores.find((store) => store.id === activeStoreId) ?? null;

  const switchStore = (store: StoreRecord) => {
    if (store.id === activeStoreId) return;
    setActiveStore(store.id);
    queryClient.clear();
    void queryClient.invalidateQueries();
    showToast(`已切换到${store.shortName}`, 'success');
  };

  const openCreate = () => {
    setFormError(null);
    setCreateOpen(true);
  };

  const openEdit = (store: StoreRecord) => {
    setFormError(null);
    setEditTarget(store);
  };

  const submitCreate = (values: StoreFormValues) => {
    setFormError(null);
    createMutation.mutate(buildPayload(values));
  };

  const submitEdit = (values: StoreFormValues) => {
    if (!editTarget) return;
    setFormError(null);
    editMutation.mutate({ storeId: editTarget.id, payload: buildPayload(values) });
  };

  let content;
  if (storesQuery.isLoading) {
    content = <Spinner label="正在加载门店…" />;
  } else if (storesQuery.isError) {
    content = (
      <ErrorState
        message={errorMessage(storesQuery.error)}
        onRetry={() => void storesQuery.refetch()}
      />
    );
  } else if (stores.length === 0) {
    content = (
      <EmptyState
        icon={<StoreIcon size={18} />}
        title="还没有门店"
        hint={
          isOwner ? '创建第一家门店后即可开始排班和记账。' : '请联系老板或管理员创建门店。'
        }
        action={
          isOwner ? (
            <Button variant="ghost" size="sm" onClick={openCreate}>
              <Plus size={15} />
              新建门店
            </Button>
          ) : undefined
        }
      />
    );
  } else {
    content = (
      <>
        <Card className="border border-brand/25 bg-brand-soft/40">
          <div className="flex items-center gap-3">
            <IconBadge tone="info">
              <StoreIcon size={18} />
            </IconBadge>
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-medium text-ink-3">当前门店</div>
              <div className="truncate text-[15px] font-bold text-ink">
                {currentStore?.name ?? '未选择门店'}
              </div>
              <div className="truncate text-[11px] text-ink-3">
                {currentStore
                  ? [currentStore.city, currentStore.timezone].filter(Boolean).join(' · ')
                  : '请从下方选择门店'}
              </div>
            </div>
            {currentStore ? <Pill tone="info">正在使用</Pill> : null}
          </div>
        </Card>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {stores.map((store) => (
            <StoreCard
              key={store.id}
              store={store}
              active={store.id === activeStoreId}
              canEdit={canManage}
              onEdit={() => openEdit(store)}
              onSwitch={() => switchStore(store)}
            />
          ))}
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow="门店管理"
        title="门店"
        subtitle={
          isOwner
            ? '创建门店、维护地址与时区，并切换当前门店。'
            : '查看你所属的门店信息。'
        }
        action={
          isOwner && stores.length > 0 ? (
            <Button onClick={openCreate}>
              <Plus size={16} />
              新建门店
            </Button>
          ) : undefined
        }
      />

      {content}

      <Card className="mt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <IconBadge tone="info">
              <Settings size={18} />
            </IconBadge>
            <div className="min-w-0">
              <div className="text-[14px] font-bold text-ink">团队与账单</div>
              <p className="text-[11.5px] text-ink-3">邀请店长员工、管理角色与订阅方案。</p>
            </div>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate('/settings')}>
            前往设置
          </Button>
        </div>
      </Card>

      <StoreFormModal
        open={createOpen}
        mode="create"
        store={null}
        submitting={createMutation.isPending}
        error={createOpen ? formError : null}
        onClose={() => {
          setCreateOpen(false);
          setFormError(null);
        }}
        onSubmit={submitCreate}
      />

      <StoreFormModal
        open={Boolean(editTarget)}
        mode="edit"
        store={editTarget}
        submitting={editMutation.isPending}
        error={editTarget ? formError : null}
        onClose={() => {
          setEditTarget(null);
          setFormError(null);
        }}
        onSubmit={submitEdit}
      />
    </>
  );
}
