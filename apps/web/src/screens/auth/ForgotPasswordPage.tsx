import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AuthLayout } from './AuthLayout';
import { api, errorMessage } from '../../lib/api';
import { Button, Field, Input } from '../../components/ui';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await api('/auth/forgot-password', { method: 'POST', body: { email } });
      setSent(true);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthLayout
      title="重置密码"
      subtitle="输入注册邮箱，我们会发送重置链接。"
      footer={
        <Link to="/login" className="font-semibold text-brand-deep">
          返回登录
        </Link>
      }
    >
      {sent ? (
        <div className="rounded-[12px] bg-[#E8F6EF] px-4 py-3.5 text-[13px] leading-5 text-[#17603f]">
          如果该邮箱已注册，重置链接已发送。链接 1 小时内有效。
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error ? <div className="text-[12px] text-danger">{error}</div> : null}
          <Field label="邮箱">
            <Input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </Field>
          <Button type="submit" size="lg" className="w-full" loading={loading}>
            发送重置链接
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
