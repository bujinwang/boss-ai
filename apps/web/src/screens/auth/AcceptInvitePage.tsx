import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AuthLayout } from './AuthLayout';
import { useAcceptInvite } from '../../auth/session';
import { errorMessage } from '../../lib/api';
import { Button, Field, Input } from '../../components/ui';

export function AcceptInvitePage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const accept = useAcceptInvite();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError('两次输入的密码不一致');
      return;
    }
    if (password.length < 12 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
      setError('密码至少 12 位，并包含字母和数字');
      return;
    }
    setError(null);
    try {
      const result = await accept.mutateAsync({ token, name, password });
      const staff = result.session.memberships[0]?.role === 'staff';
      navigate(staff ? '/staff/shifts' : '/', { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  if (!token) {
    return (
      <AuthLayout title="邀请链接无效" subtitle="链接缺少令牌，请让管理员重新邀请。">
        <Link to="/login" className="font-semibold text-brand-deep">
          返回登录
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="接受邀请"
      subtitle="设置你的姓名和密码，加入门店团队。"
      footer={
        <Link to="/login" className="font-semibold text-brand-deep">
          已有账号？去登录
        </Link>
      }
    >
      <form onSubmit={submit} className="space-y-4">
        {error ? <div className="text-[12px] text-danger">{error}</div> : null}
        <Field label="你的姓名">
          <Input value={name} onChange={(e) => setName(e.target.value)} required />
        </Field>
        <Field label="设置密码" hint="至少 12 位，含字母和数字">
          <Input
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </Field>
        <Field label="确认密码">
          <Input
            type="password"
            autoComplete="new-password"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            required
          />
        </Field>
        <Button type="submit" size="lg" className="w-full" loading={accept.isPending}>
          接受邀请并加入
        </Button>
      </form>
    </AuthLayout>
  );
}
