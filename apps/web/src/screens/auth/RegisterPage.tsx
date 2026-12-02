import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { AlertTriangle } from 'lucide-react';
import { AuthLayout } from './AuthLayout';
import { useRegister } from '../../auth/session';
import { errorMessage } from '../../lib/api';
import { Button, Field, Input } from '../../components/ui';

const schema = z
  .object({
    name: z.string().trim().min(1, '请输入姓名').max(80),
    email: z.string().trim().email('请输入有效邮箱'),
    password: z
      .string()
      .min(12, '密码至少 12 位')
      .max(128)
      .regex(/[a-zA-Z]/, '密码需包含字母')
      .regex(/\d/, '密码需包含数字'),
    confirm: z.string(),
    organizationName: z.string().trim().min(1, '请输入公司或品牌名').max(120),
    storeName: z.string().trim().min(1, '请输入首店名称').max(120),
  })
  .refine((v) => v.password === v.confirm, {
    path: ['confirm'],
    message: '两次输入的密码不一致',
  });

type Values = z.infer<typeof schema>;

export function RegisterPage() {
  const registerMutation = useRegister();
  const navigate = useNavigate();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: '',
      email: '',
      password: '',
      confirm: '',
      organizationName: '',
      storeName: '',
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    await registerMutation.mutateAsync({
      name: values.name,
      email: values.email,
      password: values.password,
      organizationName: values.organizationName,
      storeName: values.storeName,
      timezone: 'America/Edmonton',
    });
    navigate('/', { replace: true });
  });

  return (
    <AuthLayout
      title="创建你的门店"
      subtitle="14 天试用，不需要信用卡。之后可以邀请店长和员工。"
      footer={
        <>
          已经有账号？{' '}
          <Link to="/login" className="font-semibold text-brand-deep">
            登录
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4">
        {registerMutation.isError ? (
          <div className="flex items-start gap-2 rounded-[11px] bg-[#FDECEC] px-3 py-2.5 text-[12px] leading-5 text-danger">
            <AlertTriangle size={15} className="mt-0.5 shrink-0" />
            {errorMessage(registerMutation.error)}
          </div>
        ) : null}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="你的姓名" error={errors.name?.message}>
            <Input autoComplete="name" placeholder="王老板" {...register('name')} />
          </Field>
          <Field label="邮箱" error={errors.email?.message}>
            <Input type="email" autoComplete="email" placeholder="you@restaurant.ca" {...register('email')} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="公司 / 品牌名" hint="可稍后修改" error={errors.organizationName?.message}>
            <Input placeholder="茶语茶饮" {...register('organizationName')} />
          </Field>
          <Field label="首店名称" error={errors.storeName?.message}>
            <Input placeholder="市中心店" {...register('storeName')} />
          </Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="密码" hint="至少 12 位，含字母和数字" error={errors.password?.message}>
            <Input type="password" autoComplete="new-password" {...register('password')} />
          </Field>
          <Field label="确认密码" error={errors.confirm?.message}>
            <Input type="password" autoComplete="new-password" {...register('confirm')} />
          </Field>
        </div>
        <p className="text-[10.5px] leading-4 text-ink-3">
          创建账号即表示你同意仅将本产品用于自己有权管理的门店数据。税务与劳工规则为运营辅助，不替代专业意见。
        </p>
        <Button type="submit" size="lg" className="w-full" loading={registerMutation.isPending}>
          创建门店并开始
        </Button>
      </form>
    </AuthLayout>
  );
}
