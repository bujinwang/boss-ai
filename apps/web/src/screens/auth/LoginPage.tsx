import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { AlertTriangle } from 'lucide-react';
import { AuthLayout } from './AuthLayout';
import { useLogin } from '../../auth/session';
import { errorMessage } from '../../lib/api';
import { Button, Field, Input } from '../../components/ui';

const schema = z.object({
  email: z.string().trim().email('请输入有效邮箱'),
  password: z.string().min(1, '请输入密码'),
});

type Values = z.infer<typeof schema>;

export function LoginPage() {
  const login = useLogin();
  const navigate = useNavigate();
  const location = useLocation();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { email: '', password: '' } });

  const onSubmit = handleSubmit(async (values) => {
    const result = await login.mutateAsync(values);
    const role = result.session.memberships[0]?.role;
    const from = (location.state as { from?: string } | null)?.from;
    navigate(from && from !== '/login' ? from : role === 'staff' ? '/staff/shifts' : '/', {
      replace: true,
    });
  });

  return (
    <AuthLayout
      title="欢迎回来"
      subtitle="登录后查看今天的经营数据。"
      footer={
        <>
          还没有账号？{' '}
          <Link to="/register" className="font-semibold text-brand-deep">
            创建门店
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {login.isError ? (
          <div className="flex items-start gap-2 rounded-[11px] bg-[#FDECEC] px-3 py-2.5 text-[12px] leading-5 text-danger">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            {errorMessage(login.error)}
          </div>
        ) : null}
        <Field label="邮箱" error={errors.email?.message}>
          <Input
            type="email"
            autoComplete="email"
            placeholder="you@restaurant.ca"
            {...register('email')}
          />
        </Field>
        <Field label="密码" error={errors.password?.message}>
          <Input type="password" autoComplete="current-password" {...register('password')} />
        </Field>
        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-[12px] font-semibold text-brand-deep">
            忘记密码？
          </Link>
        </div>
        <Button type="submit" size="lg" className="w-full" loading={login.isPending}>
          登录
        </Button>
      </form>
    </AuthLayout>
  );
}
