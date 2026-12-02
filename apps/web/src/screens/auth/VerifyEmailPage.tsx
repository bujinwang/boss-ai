import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AuthLayout } from './AuthLayout';
import { api, errorMessage } from '../../lib/api';

export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [status, setStatus] = useState<'loading' | 'done' | 'error'>(
    token ? 'loading' : 'error',
  );
  const [message, setMessage] = useState(token ? '' : '验证链接缺少令牌。');
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    void api('/auth/verify-email', { method: 'POST', body: { token } })
      .then(() => {
        setStatus('done');
        setMessage('邮箱已验证，可以开始使用掌柜 AI。');
      })
      .catch((error) => {
        setStatus('error');
        setMessage(errorMessage(error));
      });
  }, [token]);

  return (
    <AuthLayout title="验证邮箱" subtitle="验证后我们会用它发送排班、对账与税务提醒。">
      <div
        className={`rounded-[12px] px-4 py-4 text-[13px] leading-5 ${
          status === 'done'
            ? 'bg-[#E8F6EF] text-[#17603f]'
            : status === 'error'
              ? 'bg-[#FDECEC] text-danger'
              : 'bg-[#FBFAF8] text-ink-3'
        }`}
      >
        {status === 'loading' ? '正在验证…' : message}
      </div>
      <div className="mt-4 text-[12.5px]">
        <Link to="/" className="font-semibold text-brand-deep">
          进入门店 →
        </Link>
      </div>
    </AuthLayout>
  );
}
