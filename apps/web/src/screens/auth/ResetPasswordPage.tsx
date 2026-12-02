import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AuthLayout } from './AuthLayout';
import { api, errorMessage } from '../../lib/api';
import { Button, Field, Input } from '../../components/ui';

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (password !== confirm) {
      setError('两次输入的密码不一致');
      return;
    }
    if (password.length < 12 || !/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
      setError('新密码至少 12 位，并包含字母和数字');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      await api('/auth/reset-password', { method: 'POST', body: { token, password } });
      setDone(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  if (!token) {
    return (
      <AuthLayout title="链接无效" subtitle="重置链接缺少令牌。">
        <Link to="/forgot-password" className="font-semibold text-brand-deep">
          重新发送重置链接
        </Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="设置新密码"
      subtitle="新密码至少 12 位，包含字母和数字。"
      footer={
        <Link to="/login" className="font-semibold text-brand-deep">
          返回登录
        </Link>
      }
    >
      {done ? (
        <div className="space-y-3">
          <div className="rounded-[12px] bg-[#E8F6EF] px-4 py-3.5 text-[13px] text-[#17603f]">
            密码已重置。所有旧会话已失效，请重新登录。
          </div>
          <Link to="/login" className="font-semibold text-brand-deep">
            去登录 →
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error ? <div className="text-[12px] text-danger">{error}</div> : null}
          <Field label="新密码">
            <Input
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </Field>
          <Field label="确认新密码">
            <Input
              type="password"
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={loading}>
            重置密码
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
