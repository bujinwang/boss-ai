import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { Clock, MapPin, Pencil, Plus, Store } from 'lucide-react';
import type { Membership, Store as StoreRecord } from '@bossai/shared';
import { api, errorMessage } from '../../lib/api';
import { sessionKey } from '../../auth/session';
import { useAppStore } from '../../store/appStore';
import { formatDateTime } from '../../lib/format';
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
  Select,
  Spinner,
} from '../../components/ui';
import { FormAlert } from './ConfigNotice';
import {
  TIMEZONE_OPTIONS,
  storeAddressText,
  timezoneLabel,
  zodFieldErrors,
  type StoresResponse,
} from './shared';

const storeSchema = z.object({
  name: z.string().trim().min(1, '请输入门店名称').max(120, '门店名称最多 120 个字符'),
  shortName: z.string().trim().min(1, '请输入门店简称').max(40, '简称最多 40 个字符'),
  timezone: z.string().min(1, '请选择时区').max(64),
  line1: z.string().trim().max(200, '地址最多 200 个字符'),
  city: z.string().trim().min(1, '请输入城市').max(120, '城市最多 120 个字符'),
  province: z.string().trim().regex(/^[A-Za-z]{2}$/, '请输入 2 位省份代码'),
  postalCode: z.string().trim().max(20, '邮编最多 20 个字符'),
});

interface StoreBody {
  name: string;
  shortName: string;
  timezone: string;
  address: {
    line1?: string;
    city: string;
    province: string;
    postalCode?: string;
    country: string;
  };
}

export function StoresTab({ membership }: { membership: Membership }) {
  const queryClient = useQueryClient();
  const showToast = useAppStore((s) => s.showToast);
  const activeStoreId = useAppStore((s) => s.activeStoreId);
  const setActiveStore = useAppStore((s) => s.setActiveStore);
  const owner = membership.role === 'owner';
  const canManage = owner || membership.role === 'manager';
  const organizationId = membership.organizationId;

  const storesQuery = useQuery({
    queryKey: ['stores', organizationId],
    queryFn: () => api<StoresResponse>('/stores'),
  });

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<StoreRecord | null>(null);

  if (storesQuery.isLoading) return <Spinner label="正在加载门店…" />;
  if (storesQuery.isError) {
    return (
      <ErrorState
        message={errorMessage(storesQuery.error)}
        onRetry={() => void storesQuery.refetch()}
      />
    );
  }

  const storesData = storesQuery.data;
  if (!storesData) return <Spinner label="正在加载门店…" />;
  const stores = storesData.stores;

  const openCreate = () => {
    setEditing(null);
    setFormOpen(true);
  };

  const openEdit = (store: StoreRecord) => {
    setEditing(store);
    setFormOpen(true);
  };

  const changeStore = (storeId: string) => {
    setActiveStore(storeId);
    void queryClient.invalidateQueries();
    showToast('已切换当前门店', 'success');
  };

  return (
    <div className="space-y-5">
      <SectionTitle
        title="门店"
        hint="门店名称、简称与时区用于排班、报表和日期计算。"
        action={
          owner ? (
            <Button size="sm" onClick={openCreate}>
              <Plus size={15} /> 新建门店
            </Button>
          ) : null
        }
      />

      {!canManage ? (
        <div className="rounded-[12px] bg-[#FBFAF8] px-3.5 py-2.5 text-[11.5px] leading-5 text-ink-3">
          门店信息由老板或店长维护；如需修改请联系店长。
        </div>
      ) : null}

      {stores.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Store size={20} />}
            title="还没有门店"
            hint="创建第一家门店后即可开始排班、收银与工资核算。"
            action={
              owner ? (
                <Button size="sm" onClick={openCreate}>
                  <Plus size={15} /> 新建门店
                </Button>
              ) : null
            }
          />
        </Card>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {stores.map((store) => (
            <Card key={store.id} className="flex h-full flex-col gap-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate text-[15px] font-bold text-ink">{store.name}</h3>
                    {store.id === activeStoreId ? <Pill tone="info">当前门店</Pill> : null}
                  </div>
                  <div className="mt-0.5 text-[11.5px] text-ink-3">
                    {store.shortName} · {store.city}
                  </div>
                </div>
                <IconBadge tone="info">
                  <Store size={17} />
                </IconBadge>
              </div>

              <div className="space-y-1.5 text-[12px] text-ink-3">
                <div className="flex items-start gap-1.5">
                  <Clock size={13} className="mt-0.5 shrink-0" />
                  <span className="min-w-0 break-words">{timezoneLabel(store.timezone)}</span>
                </div>
                <div className="flex items-start gap-1.5">
                  <MapPin size={13} className="mt-0.5 shrink-0" />
                  <span className="min-w-0 break-words">{storeAddressText(store)}</span>
                </div>
                <div className="text-[10.5px] text-ink-3">
                  创建于 {formatDateTime(store.createdAt)}
                </div>
              </div>

              <div className="mt-auto flex flex-wrap gap-2 pt-1">
                {store.id !== activeStoreId ? (
                  <Button variant="ghost" size="sm" onClick={() => changeStore(store.id)}>
                    设为当前门店
                  </Button>
                ) : null}
                {canManage ? (
                  <Button variant="ghost" size="sm" onClick={() => openEdit(store)}>
                    <Pencil size={13} /> 编辑
                  </Button>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      )}

      {formOpen ? (
        <StoreFormModal
          store={editing}
          organizationId={organizationId}
          onClose={() => setFormOpen(false)}
        />
      ) : null}
    </div>
  );
}

function StoreFormModal({
  store,
  organizationId,
  onClose,
}: {
  store: StoreRecord | null;
  organizationId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const showToast = useAppStore((s) => s.showToast);
  const [name, setName] = useState(store?.name ?? '');
  const [shortName, setShortName] = useState(store?.shortName ?? '');
  const [timezone, setTimezone] = useState(store?.timezone ?? 'America/Edmonton');
  const [line1, setLine1] = useState(store?.address?.line1 ?? '');
  const [city, setCity] = useState(store?.address?.city ?? store?.city ?? 'Edmonton');
  const [province, setProvince] = useState(store?.address?.province ?? 'AB');
  const [postalCode, setPostalCode] = useState(store?.address?.postalCode ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const saveMutation = useMutation({
    mutationFn: async (body: StoreBody) => {
      if (store) {
        await api<{ ok: true }>(`/stores/${store.id}`, { method: 'PATCH', body });
      } else {
        await api<{ store: StoreRecord }>('/stores', { method: 'POST', body });
      }
      return { ok: true as const };
    },
    onSuccess: () => {
      showToast(store ? '门店信息已更新' : '门店已创建', 'success');
      void queryClient.invalidateQueries({ queryKey: ['stores', organizationId] });
      void queryClient.invalidateQueries({ queryKey: ['billing', organizationId] });
      void queryClient.invalidateQueries({ queryKey: sessionKey });
      onClose();
    },
  });

  const submit = () => {
    const parsed = storeSchema.safeParse({
      name,
      shortName,
      timezone,
      line1,
      city,
      province,
      postalCode,
    });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    const values = parsed.data;
    saveMutation.mutate({
      name: values.name,
      shortName: values.shortName,
      timezone: values.timezone,
      address: {
        line1: values.line1 || undefined,
        city: values.city,
        province: values.province.toUpperCase(),
        postalCode: values.postalCode || undefined,
        country: 'CA',
      },
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={store ? '编辑门店' : '新建门店'}
      wide
      footer={
        <div className="flex gap-2.5">
          <Button variant="ghost" size="lg" className="flex-1" onClick={onClose}>
            取消
          </Button>
          <Button
            size="lg"
            className="flex-1"
            loading={saveMutation.isPending}
            onClick={submit}
          >
            {store ? '保存' : '创建门店'}
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="门店名称" error={errors.name}>
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="例如：市中心店"
            />
          </Field>
          <Field label="门店简称" error={errors.shortName}>
            <Input
              value={shortName}
              onChange={(event) => setShortName(event.target.value)}
              placeholder="用于导航与排班表"
            />
          </Field>
        </div>
        <Field label="时区" hint="影响排班与报表的日期边界" error={errors.timezone}>
          <Select value={timezone} onChange={(event) => setTimezone(event.target.value)}>
            {TIMEZONE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
            {TIMEZONE_OPTIONS.every((option) => option.value !== timezone) ? (
              <option value={timezone}>{timezone}</option>
            ) : null}
          </Select>
        </Field>
        <Field label="街道地址" hint="选填" error={errors.line1}>
          <Input
            value={line1}
            onChange={(event) => setLine1(event.target.value)}
            placeholder="例如：100 100 St NW"
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="城市" error={errors.city}>
            <Input value={city} onChange={(event) => setCity(event.target.value)} />
          </Field>
          <Field label="省份代码" hint="2 位，如 AB" error={errors.province}>
            <Input
              value={province}
              onChange={(event) => setProvince(event.target.value)}
              placeholder="AB"
              maxLength={2}
            />
          </Field>
          <Field label="邮编" hint="选填" error={errors.postalCode}>
            <Input
              value={postalCode}
              onChange={(event) => setPostalCode(event.target.value)}
              placeholder="T5J 0N3"
            />
          </Field>
        </div>
        {saveMutation.isError ? (
          <FormAlert message={errorMessage(saveMutation.error)} />
        ) : null}
      </div>
    </Modal>
  );
}
