import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { Pencil, ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react';
import type { Membership, Role, SessionResponse } from '@bossai/shared';
import { api, errorMessage } from '../../lib/api';
import { sessionKey } from '../../auth/session';
import { useAppStore } from '../../store/appStore';
import { formatDateTime } from '../../lib/format';
import {
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Modal,
  Pill,
  SectionTitle,
  Select,
  Spinner,
} from '../../components/ui';
import { FormAlert } from './ConfigNotice';
import {
  ROLE_LABELS,
  zodFieldErrors,
  type InviteResponse,
  type Member,
  type MembersResponse,
  type StoresResponse,
} from './shared';

const ROLE_ORDER: Record<Role, number> = { owner: 0, manager: 1, staff: 2 };

function roleTone(role: Role): 'info' | 'success' | 'default' {
  if (role === 'owner') return 'info';
  if (role === 'manager') return 'success';
  return 'default';
}

const inviteSchema = z.object({
  email: z.string().trim().min(3, '请输入邮箱').max(254, '邮箱过长').email('请输入有效邮箱'),
  role: z.enum(['manager', 'staff']),
  storeId: z.string().min(1, '请选择门店'),
  staffName: z.string().trim().max(80, '姓名最多 80 个字符'),
});

export function TeamTab({
  session,
  membership,
}: {
  session: SessionResponse;
  membership: Membership;
}) {
  const queryClient = useQueryClient();
  const showToast = useAppStore((s) => s.showToast);
  const activeStoreId = useAppStore((s) => s.activeStoreId);
  const canView = membership.role === 'owner' || membership.role === 'manager';
  const canManage = membership.role === 'owner';
  const organizationId = membership.organizationId;

  const membersQuery = useQuery({
    queryKey: ['members', organizationId],
    queryFn: () => api<MembersResponse>('/members'),
    enabled: canView,
  });
  const storesQuery = useQuery({
    queryKey: ['stores', organizationId],
    queryFn: () => api<StoresResponse>('/stores'),
    enabled: canView,
  });

  const [inviteOpen, setInviteOpen] = useState(false);
  const [editing, setEditing] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);

  const removeMutation = useMutation({
    mutationFn: (membershipId: string) =>
      api<{ ok: true }>(`/members/${membershipId}`, { method: 'DELETE' }),
    onSuccess: () => {
      showToast('成员已移除', 'success');
      void queryClient.invalidateQueries({ queryKey: ['members', organizationId] });
      void queryClient.invalidateQueries({ queryKey: sessionKey });
    },
  });

  if (!canView) {
    return (
      <EmptyState
        icon={<ShieldCheck size={20} />}
        title="仅老板和店长可查看团队"
        hint="请联系老板或店长添加、调整成员。"
      />
    );
  }

  if (membersQuery.isLoading) return <Spinner label="正在加载成员…" />;
  if (membersQuery.isError) {
    return (
      <ErrorState
        message={errorMessage(membersQuery.error)}
        onRetry={() => void membersQuery.refetch()}
      />
    );
  }

  const membersData = membersQuery.data;
  if (!membersData) return <Spinner label="正在加载成员…" />;
  const stores = storesQuery.data?.stores ?? [];
  const members = [...membersData.members].sort(
    (a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.name.localeCompare(b.name, 'zh-CN'),
  );
  const ownerCount = members.filter((member) => member.role === 'owner').length;

  const storeLabel = (storeId: string | null) => {
    if (!storeId) return '全部门店';
    return stores.find((store) => store.id === storeId)?.shortName ?? '未知门店';
  };

  const openInvite = () => {
    setInviteOpen(true);
  };

  const canInvite =
    membership.role === 'owner'
      ? stores.length > 0
      : Boolean(membership.storeId ?? membership.stores[0]?.id);

  return (
    <div className="space-y-5">
      <SectionTitle
        title="团队成员"
        hint={
          canManage
            ? '管理组织内的老板、店长与员工。邀请邮件由服务端发送。'
            : '仅显示你可管理门店的成员；你可以邀请员工。'
        }
        action={
          <Button size="sm" onClick={openInvite} disabled={!canInvite}>
            <UserPlus size={15} /> 邀请成员
          </Button>
        }
      />

      {!canInvite ? (
        <Card>
          <p className="text-[12px] text-ink-3">当前账号还没有可分配的门店，暂时无法发送邀请。</p>
        </Card>
      ) : null}

      {canManage && ownerCount <= 1 ? (
        <div className="rounded-[12px] bg-[#FBFAF8] px-3.5 py-2.5 text-[11.5px] leading-5 text-ink-3">
          组织至少需要一位老板。当前唯一老板不能被移除或降级；如需转移，请先把另一位成员设为老板。
        </div>
      ) : null}

      {removeMutation.isError ? (
        <FormAlert message={errorMessage(removeMutation.error)} />
      ) : null}

      <Card>
        {members.length === 0 ? (
          <EmptyState
            icon={<Users size={20} />}
            title="还没有可显示的成员"
            hint="邀请员工或店长加入你的组织。"
            action={
              canInvite ? (
                <Button size="sm" onClick={openInvite}>
                  <UserPlus size={15} /> 邀请成员
                </Button>
              ) : null
            }
          />
        ) : (
          <div>
            {members.map((member) => {
              const soleOwner = member.role === 'owner' && ownerCount <= 1;
              const isSelf = member.userId === session.user.id;
              return (
                <div
                  key={member.id}
                  className="flex flex-col gap-3 border-b border-line/70 py-3.5 first:pt-0 last:border-0 last:pb-0 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F1F0EC] text-[12px] font-bold text-ink">
                      {member.name.slice(0, 1)}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-[13.5px] font-semibold text-ink">
                          {member.name}
                        </span>
                        {isSelf ? <span className="text-[10.5px] text-ink-3">（你）</span> : null}
                      </div>
                      <div className="truncate text-[11.5px] text-ink-3">{member.email}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                    <Pill tone={roleTone(member.role)}>{ROLE_LABELS[member.role]}</Pill>
                    <span className="text-[11.5px] text-ink-3">{storeLabel(member.storeId)}</span>
                    <span className="hidden text-[10.5px] text-ink-3 sm:inline">
                      加入于 {formatDateTime(member.joinedAt)}
                    </span>
                    {canManage ? (
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={soleOwner}
                          title={soleOwner ? '组织至少需要一位老板' : '编辑成员'}
                          onClick={() => setEditing(member)}
                        >
                          <Pencil size={13} /> 编辑
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-danger"
                          disabled={soleOwner}
                          title={soleOwner ? '组织至少需要一位老板' : '移除成员'}
                          onClick={() => {
                            removeMutation.reset();
                            setRemoving(member);
                          }}
                        >
                          <Trash2 size={13} /> 移除
                        </Button>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {inviteOpen ? (
        <InviteModal
          membership={membership}
          stores={stores}
          activeStoreId={activeStoreId}
          onClose={() => setInviteOpen(false)}
        />
      ) : null}

      {editing ? (
        <EditMemberModal
          member={editing}
          stores={stores}
          organizationId={organizationId}
          onClose={() => setEditing(null)}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(removing)}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          removeMutation.mutate(removing.id, {
            onSuccess: () => setRemoving(null),
            onError: () => setRemoving(null),
          });
        }}
        title="移除成员"
        description={
          removing
            ? `确定将 ${removing.name}（${removing.email}）从组织中移除吗？该成员的门店账号会立即失效，历史排班与工资记录会保留。`
            : ''
        }
        confirmLabel="移除成员"
        tone="danger"
        loading={removeMutation.isPending}
      />
    </div>
  );
}

function InviteModal({
  membership,
  stores,
  activeStoreId,
  onClose,
}: {
  membership: Membership;
  stores: StoresResponse['stores'];
  activeStoreId: string | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const showToast = useAppStore((s) => s.showToast);
  const isOwner = membership.role === 'owner';
  const managerStoreId = membership.storeId ?? membership.stores[0]?.id ?? '';
  const defaultStoreId = isOwner ? (activeStoreId ?? stores[0]?.id ?? '') : managerStoreId;

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'manager' | 'staff'>('staff');
  const [storeId, setStoreId] = useState(defaultStoreId);
  const [staffName, setStaffName] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<InviteResponse | null>(null);

  const inviteMutation = useMutation({
    mutationFn: (body: {
      email: string;
      role: 'manager' | 'staff';
      storeId: string;
      staffName?: string;
    }) => api<InviteResponse>('/auth/invite', { method: 'POST', body }),
    onSuccess: (data) => {
      setResult(data);
      showToast(
        data.emailDelivered ? '邀请邮件已发送' : '邀请已创建，但邀请邮件未送达',
        data.emailDelivered ? 'success' : 'danger',
      );
      void queryClient.invalidateQueries({
        queryKey: ['members', membership.organizationId],
      });
    },
  });

  const submit = () => {
    const effectiveRole: 'manager' | 'staff' = isOwner ? role : 'staff';
    const effectiveStoreId = isOwner ? storeId : managerStoreId;
    const parsed = inviteSchema.safeParse({
      email,
      role: effectiveRole,
      storeId: effectiveStoreId,
      staffName,
    });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    inviteMutation.mutate({
      email: parsed.data.email,
      role: parsed.data.role,
      storeId: parsed.data.storeId,
      staffName: parsed.data.staffName.trim() ? parsed.data.staffName.trim() : undefined,
    });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="邀请成员"
      footer={
        result ? (
          <Button size="lg" className="w-full" onClick={onClose}>
            完成
          </Button>
        ) : (
          <div className="flex gap-2.5">
            <Button variant="ghost" size="lg" className="flex-1" onClick={onClose}>
              取消
            </Button>
            <Button
              size="lg"
              className="flex-1"
              loading={inviteMutation.isPending}
              onClick={submit}
            >
              发送邀请
            </Button>
          </div>
        )
      }
    >
      {result ? (
        <div className="space-y-3">
          <div className="rounded-[12px] border border-line bg-[#FBFAF8] p-3.5 text-[13px] leading-5">
            <div className="font-semibold text-ink">
              {result.added ? '已直接加入组织' : '邀请已创建'}
            </div>
            <div className="mt-1.5 text-ink-3">邮箱：{result.email}</div>
            <div className="text-ink-3">
              {result.added
                ? '对方已有账号，登录后切换组织即可看到本门店。'
                : `有效期：${result.expiresInDays} 天`}
            </div>
          </div>
          {result.added ? (
            <div className="rounded-[11px] bg-[#E8F6EF] px-3 py-2.5 text-[12px] leading-5 text-success">
              成员已加入。请对方登录后，在侧边栏切换组织。
            </div>
          ) : result.emailDelivered ? (
            <div className="rounded-[11px] bg-[#E8F6EF] px-3 py-2.5 text-[12px] leading-5 text-success">
              邀请邮件已送达。对方打开邮件中的链接即可设置密码并加入组织。
            </div>
          ) : (
            <div className="rounded-[11px] bg-[#FDECEC] px-3 py-2.5 text-[12px] leading-5 text-danger">
              邀请已创建，但邮件未送达。通常是因为服务端未配置邮件服务（RESEND_API_KEY）或发送失败。请配置后重新邀请，或联系管理员处理。
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <Field label="邮箱" error={errors.email}>
            <Input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              placeholder="member@restaurant.ca"
            />
          </Field>
          <Field label="姓名" hint="选填" error={errors.staffName}>
            <Input
              value={staffName}
              onChange={(event) => setStaffName(event.target.value)}
              autoComplete="name"
              placeholder="成员姓名"
            />
          </Field>
          <Field label="角色" error={errors.role}>
            <Select
              value={isOwner ? role : 'staff'}
              disabled={!isOwner}
              onChange={(event) => setRole(event.target.value as 'manager' | 'staff')}
            >
              {isOwner ? <option value="manager">店长</option> : null}
              <option value="staff">员工</option>
            </Select>
          </Field>
          <Field
            label="所属门店"
            hint={isOwner ? undefined : '店长只能邀请到自己的门店'}
            error={errors.storeId}
          >
            <Select
              value={isOwner ? storeId : managerStoreId}
              disabled={!isOwner}
              onChange={(event) => setStoreId(event.target.value)}
            >
              {isOwner ? (
                stores.length > 0 ? (
                  stores.map((store) => (
                    <option key={store.id} value={store.id}>
                      {store.name}
                    </option>
                  ))
                ) : (
                  <option value="">无可选门店</option>
                )
              ) : (
                <option value={managerStoreId}>
                  {membership.stores[0]?.name ?? '当前门店'}
                </option>
              )}
            </Select>
          </Field>
          <p className="text-[11px] leading-5 text-ink-3">
            邀请链接有效期 7 天。对方接受邀请后才能登录并出现在成员列表。
          </p>
          {inviteMutation.isError ? (
            <FormAlert message={errorMessage(inviteMutation.error)} />
          ) : null}
        </div>
      )}
    </Modal>
  );
}

function EditMemberModal({
  member,
  stores,
  organizationId,
  onClose,
}: {
  member: Member;
  stores: StoresResponse['stores'];
  organizationId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const showToast = useAppStore((s) => s.showToast);
  const [role, setRole] = useState<Role>(member.role);
  const [storeId, setStoreId] = useState(member.storeId ?? '');
  const [error, setError] = useState('');

  const updateMutation = useMutation({
    mutationFn: (body: { role: Role; storeId: string | null }) =>
      api<{ ok: true }>(`/members/${member.id}`, { method: 'PATCH', body }),
    onSuccess: () => {
      showToast('成员信息已更新', 'success');
      void queryClient.invalidateQueries({ queryKey: ['members', organizationId] });
      void queryClient.invalidateQueries({ queryKey: sessionKey });
      onClose();
    },
  });

  const submit = () => {
    if (role !== 'owner' && !storeId) {
      setError('请选择成员所属门店');
      return;
    }
    setError('');
    updateMutation.mutate({ role, storeId: role === 'owner' ? null : storeId });
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`编辑 ${member.name}`}
      footer={
        <div className="flex gap-2.5">
          <Button variant="ghost" size="lg" className="flex-1" onClick={onClose}>
            取消
          </Button>
          <Button
            size="lg"
            className="flex-1"
            loading={updateMutation.isPending}
            onClick={submit}
          >
            保存
          </Button>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="rounded-[12px] bg-[#FBFAF8] px-3.5 py-2.5 text-[12px] leading-5 text-ink-3">
          {member.name} · {member.email}
        </div>
        <Field label="角色">
          <Select value={role} onChange={(event) => setRole(event.target.value as Role)}>
            <option value="owner">老板</option>
            <option value="manager">店长</option>
            <option value="staff">员工</option>
          </Select>
        </Field>
        {role === 'owner' ? (
          <p className="text-[11.5px] leading-5 text-ink-3">老板可访问组织内全部门店。</p>
        ) : (
          <Field label="所属门店" error={error}>
            <Select value={storeId} onChange={(event) => setStoreId(event.target.value)}>
              <option value="">请选择门店</option>
              {stores.map((store) => (
                <option key={store.id} value={store.id}>
                  {store.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {updateMutation.isError ? (
          <FormAlert message={errorMessage(updateMutation.error)} />
        ) : null}
      </div>
    </Modal>
  );
}
