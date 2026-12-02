import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { CheckCircle2, LogOut, Mail } from 'lucide-react';
import type { Membership, SessionResponse } from '@bossai/shared';
import { api, errorMessage } from '../../lib/api';
import { sessionKey, useLogout } from '../../auth/session';
import type { SessionEnvelope } from '../../auth/session';
import { useAppStore } from '../../store/appStore';
import { formatDateTime } from '../../lib/format';
import {
  Button,
  Card,
  ConfirmDialog,
  Field,
  Input,
  Pill,
  SectionTitle,
} from '../../components/ui';
import { FormAlert } from './ConfigNotice';
import {
  PLAN_LABELS,
  ROLE_LABELS,
  zodFieldErrors,
  type SessionResponseEnvelope,
} from './shared';

const nameSchema = z.object({
  name: z.string().trim().min(1, '请输入姓名').max(80, '姓名最多 80 个字符'),
});

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, '请输入当前密码').max(128, '当前密码最多 128 个字符'),
    newPassword: z
      .string()
      .min(12, '新密码至少 12 位')
      .max(128, '新密码最多 128 个字符')
      .regex(/[a-zA-Z]/, '新密码需包含字母')
      .regex(/\d/, '新密码需包含数字'),
    confirmPassword: z.string().min(1, '请再次输入新密码'),
  })
  .refine((values) => values.newPassword === values.confirmPassword, {
    message: '两次输入的新密码不一致',
    path: ['confirmPassword'],
  });

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line/60 py-2 last:border-0">
      <span className="shrink-0 text-[11.5px] text-ink-3">{label}</span>
      <span className="min-w-0 break-words text-right text-[12.5px] font-medium text-ink">
        {children}
      </span>
    </div>
  );
}

export function ProfileTab({
  session,
  membership,
}: {
  session: SessionResponse;
  membership: Membership;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const showToast = useAppStore((s) => s.showToast);
  const logout = useLogout();

  const [name, setName] = useState(session.user.name);
  const [nameErrors, setNameErrors] = useState<Record<string, string>>({});
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordErrors, setPasswordErrors] = useState<Record<string, string>>({});
  const [logoutOpen, setLogoutOpen] = useState(false);

  useEffect(() => {
    setName(session.user.name);
  }, [session.user.name]);

  const applySession = (data: SessionResponseEnvelope) => {
    queryClient.setQueryData<SessionEnvelope>(sessionKey, { session: data.session });
    void queryClient.invalidateQueries({ queryKey: sessionKey });
  };

  const nameMutation = useMutation({
    mutationFn: (value: string) =>
      api<SessionResponseEnvelope>('/auth/profile', { method: 'PATCH', body: { name: value } }),
    onSuccess: (data) => {
      applySession(data);
      setName(data.session.user.name);
      showToast('姓名已更新', 'success');
    },
  });

  const passwordMutation = useMutation({
    mutationFn: (body: { currentPassword: string; newPassword: string }) =>
      api<SessionResponseEnvelope>('/auth/profile', { method: 'PATCH', body }),
    onSuccess: (data) => {
      applySession(data);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      showToast('密码已更新，其他设备已退出登录', 'success');
    },
  });

  const resendMutation = useMutation({
    mutationFn: () => api<{ ok: true }>('/auth/resend-verification', { method: 'POST' }),
    onSuccess: () => showToast('验证邮件已发送，请查收收件箱与垃圾邮件', 'success'),
  });

  const submitName = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = nameSchema.safeParse({ name });
    if (!parsed.success) {
      setNameErrors(zodFieldErrors(parsed.error));
      return;
    }
    setNameErrors({});
    nameMutation.mutate(parsed.data.name);
  };

  const submitPassword = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = passwordSchema.safeParse({ currentPassword, newPassword, confirmPassword });
    if (!parsed.success) {
      setPasswordErrors(zodFieldErrors(parsed.error));
      return;
    }
    setPasswordErrors({});
    passwordMutation.mutate({
      currentPassword: parsed.data.currentPassword,
      newPassword: parsed.data.newPassword,
    });
  };

  const handleLogout = async () => {
    try {
      await logout.mutateAsync();
    } finally {
      navigate('/login', { replace: true });
    }
  };

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex items-start gap-3">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[18px] font-bold text-brand-deep">
            {session.user.name.slice(0, 1)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-[17px] font-bold text-ink">{session.user.name}</h2>
              <Pill tone="info">{ROLE_LABELS[membership.role]}</Pill>
              {session.user.emailVerified ? (
                <Pill tone="success">
                  <CheckCircle2 size={12} /> 邮箱已验证
                </Pill>
              ) : (
                <Pill tone="warn">邮箱未验证</Pill>
              )}
            </div>
            <p className="mt-0.5 break-all text-[12px] text-ink-3">{session.user.email}</p>
          </div>
        </div>
        <div className="mt-4 grid gap-x-6 sm:grid-cols-2">
          <InfoRow label="组织">{membership.organizationName}</InfoRow>
          <InfoRow label="套餐">{PLAN_LABELS[membership.plan]}</InfoRow>
          <InfoRow label="角色">{ROLE_LABELS[membership.role]}</InfoRow>
          <InfoRow label="账号创建于">{formatDateTime(session.user.createdAt)}</InfoRow>
        </div>
      </Card>

      {!session.user.emailVerified ? (
        <Card className="border border-[#F2D3A7] bg-[#FFFBF3]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-2.5">
              <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-[#FEF4E4] text-[#B97708]">
                <Mail size={17} />
              </span>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-ink">验证邮箱</div>
                <p className="mt-0.5 text-[12px] leading-5 text-ink-3">
                  请验证 {session.user.email}。未验证的邮箱可能收不到邀请、排班与账单通知。
                </p>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              className="shrink-0"
              loading={resendMutation.isPending}
              onClick={() => resendMutation.mutate()}
            >
              重新发送验证邮件
            </Button>
          </div>
          {resendMutation.isError ? (
            <div className="mt-3">
              <FormAlert message={errorMessage(resendMutation.error)} />
            </div>
          ) : null}
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <SectionTitle title="基本信息" hint="姓名会显示在排班、聊天与审计记录中。" />
          <form className="space-y-3" onSubmit={submitName}>
            <Field label="姓名" error={nameErrors.name}>
              <Input
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoComplete="name"
                placeholder="请输入姓名"
              />
            </Field>
            <Field label="邮箱" hint="邮箱修改需联系管理员">
              <Input value={session.user.email} disabled readOnly />
            </Field>
            {nameMutation.isError ? <FormAlert message={errorMessage(nameMutation.error)} /> : null}
            <Button type="submit" loading={nameMutation.isPending}>
              保存姓名
            </Button>
          </form>
        </Card>

        <Card>
          <SectionTitle title="修改密码" hint="修改后当前设备保持登录，其他设备会退出。" />
          <form className="space-y-3" onSubmit={submitPassword}>
            <Field label="当前密码" error={passwordErrors.currentPassword}>
              <Input
                type="password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                autoComplete="current-password"
              />
            </Field>
            <Field
              label="新密码"
              hint="至少 12 位，需包含字母和数字"
              error={passwordErrors.newPassword}
            >
              <Input
                type="password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                autoComplete="new-password"
              />
            </Field>
            <Field label="确认新密码" error={passwordErrors.confirmPassword}>
              <Input
                type="password"
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                autoComplete="new-password"
              />
            </Field>
            {passwordMutation.isError ? (
              <FormAlert message={errorMessage(passwordMutation.error)} />
            ) : null}
            <Button type="submit" loading={passwordMutation.isPending}>
              更新密码
            </Button>
          </form>
        </Card>
      </div>

      <Card>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-[14px] font-semibold text-ink">退出登录</div>
            <p className="mt-0.5 text-[12px] leading-5 text-ink-3">
              退出当前账号并清除本地业务数据缓存。
            </p>
          </div>
          <Button variant="ghost" className="shrink-0" onClick={() => setLogoutOpen(true)}>
            <LogOut size={15} /> 退出登录
          </Button>
        </div>
      </Card>

      <ConfirmDialog
        open={logoutOpen}
        onClose={() => setLogoutOpen(false)}
        onConfirm={() => void handleLogout()}
        title="退出登录"
        description="确定要退出当前账号吗？未同步的本地操作会丢失。"
        confirmLabel="退出登录"
        tone="danger"
        loading={logout.isPending}
      />
    </div>
  );
}
