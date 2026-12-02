import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2, Truck } from 'lucide-react';
import type { Supplier } from '@bossai/shared';
import { api, errorMessage } from '../../lib/api';
import { useAppStore } from '../../store/appStore';
import {
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  Pill,
  SectionTitle,
  Spinner,
} from '../../components/ui';
import type { Column } from '../../components/ui';
import { qk } from './types';
import type { SuppliersResponse } from './types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function SuppliersTab({
  orgId,
  canManage,
}: {
  orgId: string | null;
  canManage: boolean;
}) {
  const [modal, setModal] = useState<{ supplier: Supplier | null } | null>(null);
  const [deactivateTarget, setDeactivateTarget] = useState<Supplier | null>(null);
  const queryClient = useQueryClient();
  const showToast = useAppStore((state) => state.showToast);

  const query = useQuery({
    queryKey: qk.suppliers(orgId),
    queryFn: () => api<SuppliersResponse>('/suppliers'),
    enabled: Boolean(orgId),
  });

  const deactivate = useMutation({
    mutationFn: (supplierId: string) =>
      api<{ ok: true }>(`/suppliers/${supplierId}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast('供应商已停用', 'success');
      void queryClient.invalidateQueries({ queryKey: qk.suppliers(orgId) });
      void queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['payables'] });
      setDeactivateTarget(null);
    },
    onError: (error) => showToast(errorMessage(error), 'danger'),
  });

  const suppliers = query.data?.suppliers ?? [];

  const columns: Column<Supplier>[] = [
    {
      key: 'name',
      header: '供应商',
      render: (supplier) => (
        <div>
          <div className="font-semibold text-ink">{supplier.name}</div>
          <div className="text-[11px] text-ink-3">
            {supplier.email ?? supplier.phone ?? '未填写联系方式'}
          </div>
        </div>
      ),
    },
    {
      key: 'contact',
      header: '联系方式',
      render: (supplier) => (
        <div className="text-[12px] text-ink-3">
          <div>{supplier.email ?? '—'}</div>
          <div>{supplier.phone ?? '—'}</div>
        </div>
      ),
    },
    {
      key: 'termsDays',
      header: '账期',
      align: 'right',
      render: (supplier) => (
        <span className="num">{supplier.termsDays} 天</span>
      ),
    },
    {
      key: 'earlyPayDiscountPct',
      header: '早付折扣',
      align: 'right',
      render: (supplier) =>
        supplier.earlyPayDiscountPct > 0 ? (
          <Pill tone="success">{supplier.earlyPayDiscountPct}%</Pill>
        ) : (
          <span className="text-ink-3">—</span>
        ),
    },
  ];

  if (canManage) {
    columns.push({
      key: 'actions',
      header: '',
      align: 'right',
      render: (supplier) => (
        <div className="flex items-center justify-end gap-1">
          <button
            type="button"
            aria-label={`编辑 ${supplier.name}`}
            onClick={() => setModal({ supplier })}
            className="press flex h-9 w-9 items-center justify-center rounded-[10px] text-ink-3 hover:bg-[#F1F0EC] hover:text-ink"
          >
            <Pencil size={15} />
          </button>
          <button
            type="button"
            aria-label={`停用 ${supplier.name}`}
            onClick={() => setDeactivateTarget(supplier)}
            className="press flex h-9 w-9 items-center justify-center rounded-[10px] text-ink-3 hover:bg-[#FDECEC] hover:text-danger"
          >
            <Trash2 size={15} />
          </button>
        </div>
      ),
    });
  }

  return (
    <div className="space-y-4">
      <Card>
        <SectionTitle
          title="供应商"
          hint="供应商账期与早付折扣会用于采购单和应付账款"
          action={
            canManage ? (
              <Button size="sm" onClick={() => setModal({ supplier: null })}>
                <Plus size={15} />
                新增供应商
              </Button>
            ) : undefined
          }
        />
        {query.isLoading ? (
          <Spinner />
        ) : query.isError ? (
          <ErrorState
            message={errorMessage(query.error)}
            onRetry={() => void query.refetch()}
          />
        ) : (
          <DataTable
            columns={columns}
            rows={suppliers}
            rowKey={(supplier) => supplier.id}
            empty={
              <EmptyState
                icon={<Truck size={20} />}
                title="还没有供应商"
                hint="新增供应商后即可创建采购单，并按账期生成应付。"
                action={
                  canManage ? (
                    <Button size="sm" onClick={() => setModal({ supplier: null })}>
                      新增供应商
                    </Button>
                  ) : undefined
                }
              />
            }
          />
        )}
      </Card>

      {modal ? (
        <SupplierModal
          key={modal.supplier?.id ?? 'new'}
          supplier={modal.supplier}
          onClose={() => setModal(null)}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deactivateTarget)}
        onClose={() => setDeactivateTarget(null)}
        onConfirm={() => {
          if (deactivateTarget) deactivate.mutate(deactivateTarget.id);
        }}
        title="停用供应商"
        description={
          <div>
            停用 <span className="font-semibold">{deactivateTarget?.name}</span>{' '}
            后将无法在新建采购单时选择该供应商；历史采购单与应付记录会保留。
          </div>
        }
        confirmLabel="停用"
        tone="danger"
        loading={deactivate.isPending}
      />
    </div>
  );
}

function SupplierModal({
  supplier,
  onClose,
}: {
  supplier: Supplier | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const showToast = useAppStore((state) => state.showToast);
  const [name, setName] = useState(supplier?.name ?? '');
  const [email, setEmail] = useState(supplier?.email ?? '');
  const [phone, setPhone] = useState(supplier?.phone ?? '');
  const [termsDays, setTermsDays] = useState(String(supplier?.termsDays ?? 30));
  const [discount, setDiscount] = useState(
    String(supplier?.earlyPayDiscountPct ?? 0),
  );
  const [formError, setFormError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      supplier
        ? api<{ supplier: Supplier }>(`/suppliers/${supplier.id}`, {
            method: 'PATCH',
            body,
          })
        : api<{ supplier: Supplier }>('/suppliers', { method: 'POST', body }),
    onSuccess: () => {
      showToast(supplier ? '供应商已更新' : '供应商已创建', 'success');
      void queryClient.invalidateQueries({ queryKey: ['suppliers'] });
      void queryClient.invalidateQueries({ queryKey: ['purchase-orders'] });
      void queryClient.invalidateQueries({ queryKey: ['payables'] });
      onClose();
    },
    onError: (error) => {
      const message = errorMessage(error);
      setFormError(message);
      showToast(message, 'danger');
    },
  });

  const submit = () => {
    setFormError(null);
    if (!name.trim()) {
      setFormError('请填写供应商名称');
      return;
    }
    if (email.trim() && !EMAIL_RE.test(email.trim())) {
      setFormError('邮箱格式不正确');
      return;
    }
    const terms = Number(termsDays);
    if (!Number.isInteger(terms) || terms < 0 || terms > 180) {
      setFormError('账期需为 0–180 的整数天');
      return;
    }
    const discountValue = Number(discount);
    if (
      !Number.isFinite(discountValue) ||
      discountValue < 0 ||
      discountValue > 20
    ) {
      setFormError('早付折扣需在 0–20% 之间');
      return;
    }
    mutation.mutate({
      name: name.trim(),
      ...(email.trim() ? { email: email.trim() } : {}),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      termsDays: terms,
      earlyPayDiscountPct: discountValue,
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={supplier ? '编辑供应商' : '新增供应商'}
      footer={
        <div className="flex gap-2.5">
          <Button variant="ghost" size="lg" className="flex-1" onClick={onClose}>
            取消
          </Button>
          <Button
            type="submit"
            form="supplier-form"
            size="lg"
            className="flex-1"
            loading={mutation.isPending}
          >
            保存
          </Button>
        </div>
      }
    >
      <form
        id="supplier-form"
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {formError ? (
          <div className="rounded-[10px] bg-[#FDECEC] px-3 py-2 text-[12px] text-danger">
            {formError}
          </div>
        ) : null}
        <Field label="供应商名称">
          <Input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="例如 北城食品"
            autoFocus
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="邮箱（可选）">
            <Input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="order@supplier.ca"
            />
          </Field>
          <Field label="电话（可选）">
            <Input
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder="780-000-0000"
            />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="账期（天）">
            <Input
              type="number"
              min={0}
              max={180}
              step={1}
              inputMode="numeric"
              value={termsDays}
              onChange={(event) => setTermsDays(event.target.value)}
            />
          </Field>
          <Field label="早付折扣（%）" hint="0–20">
            <Input
              type="number"
              min={0}
              max={20}
              step="0.01"
              inputMode="decimal"
              value={discount}
              onChange={(event) => setDiscount(event.target.value)}
            />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
