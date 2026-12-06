import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Download, ShieldCheck, Trash2 } from 'lucide-react';
import type { Membership, SessionResponse } from '@bossai/shared';
import { api, apiDownload, errorMessage } from '../../lib/api';
import { sessionKey } from '../../auth/session';
import { useAppStore } from '../../store/appStore';
import {
  Button,
  Card,
  Field,
  IconBadge,
  Input,
  Modal,
  Pill,
  SectionTitle,
} from '../../components/ui';
import { FormAlert } from './ConfigNotice';

export function DataPrivacyTab({
  session,
  membership,
}: {
  session: SessionResponse;
  membership: Membership;
}) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const showToast = useAppStore((s) => s.showToast);

  const [accountOpen, setAccountOpen] = useState(false);
  const [accountPassword, setAccountPassword] = useState('');
  const [accountConfirmation, setAccountConfirmation] = useState('');
  const [orgOpen, setOrgOpen] = useState(false);
  const [orgPassword, setOrgPassword] = useState('');
  const [orgConfirmation, setOrgConfirmation] = useState('');

  const clearClientSession = () => {
    queryClient.setQueryData(sessionKey, { session: null });
    queryClient.clear();
    useAppStore.setState({ activeOrgId: null, activeStoreId: null, assistantOpen: false });
  };

  const accountExport = useMutation({
    mutationFn: () => apiDownload('/me/export', 'bossai-account-export.json'),
    onSuccess: () => showToast('账号数据已开始下载', 'success'),
  });

  const organizationExport = useMutation({
    mutationFn: () => apiDownload('/organization/export', 'bossai-organization-export.json'),
    onSuccess: () => showToast('组织数据已开始下载', 'success'),
  });

  const deleteAccount = useMutation({
    mutationFn: () =>
      api<{ ok: true }>('/me', {
        method: 'DELETE',
        body: { password: accountPassword, confirmation: accountConfirmation },
      }),
    onSuccess: () => {
      showToast('账号已删除', 'success');
      clearClientSession();
      navigate('/login', { replace: true });
    },
  });

  const deleteOrganization = useMutation({
    mutationFn: () =>
      api<{ ok: true }>('/organization', {
        method: 'DELETE',
        body: { password: orgPassword, confirmation: orgConfirmation },
      }),
    onSuccess: () => {
      showToast('组织已删除', 'success');
      clearClientSession();
      navigate('/login', { replace: true });
    },
  });

  const closeAccountDialog = () => {
    setAccountOpen(false);
    setAccountPassword('');
    setAccountConfirmation('');
    deleteAccount.reset();
  };

  const closeOrgDialog = () => {
    setOrgOpen(false);
    setOrgPassword('');
    setOrgConfirmation('');
    deleteOrganization.reset();
  };

  const isOwner = membership.role === 'owner';

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex items-start gap-3">
          <IconBadge tone="info">
            <ShieldCheck size={18} />
          </IconBadge>
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold text-ink">数据与隐私</h2>
            <p className="mt-1 text-[12px] leading-5 text-ink-3">
              导出你在掌柜 AI 中的数据，或管理账号与组织的删除。数据导出为 JSON 文件，
              不包含密码哈希、登录会话或第三方集成密钥。
            </p>
          </div>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <SectionTitle
            title="导出我的数据"
            hint="账号资料、组织成员关系、员工档案、排班、工时、工资明细、聊天与 AI 对话。"
          />
          {accountExport.isError ? (
            <div className="mb-3">
              <FormAlert message={errorMessage(accountExport.error)} />
            </div>
          ) : null}
          <Button
            variant="secondary"
            loading={accountExport.isPending}
            onClick={() => accountExport.mutate()}
          >
            <Download size={15} /> 下载我的数据
          </Button>
        </Card>

        {isOwner ? (
          <Card>
            <SectionTitle
              title="导出组织数据"
              hint="门店、团队、排班、库存、采购、销售、对账、工资、审计与文件清单。"
            />
            {organizationExport.isError ? (
              <div className="mb-3">
                <FormAlert message={errorMessage(organizationExport.error)} />
              </div>
            ) : null}
            <Button
              variant="secondary"
              loading={organizationExport.isPending}
              onClick={() => organizationExport.mutate()}
            >
              <Download size={15} /> 下载组织数据
            </Button>
          </Card>
        ) : null}
      </div>

      <Card className="border border-[#F0C6C6] bg-[#FFF9F9]">
        <SectionTitle title="删除账号" hint="永久删除你的登录账号。此操作不可撤销。" />
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="min-w-0 text-[12px] leading-5 text-ink-3">
            登录账号、会话、AI 对话与通知会被删除；工资单、工时和排班等雇佣记录会按法定
            要求保留，并与登录账号解除关联。
            {isOwner
              ? ' 老板账号需先转让组织所有权，或删除组织后才能删除。'
              : null}
          </p>
          <Button
            variant="danger"
            className="shrink-0"
            onClick={() => setAccountOpen(true)}
          >
            <Trash2 size={15} /> 删除我的账号
          </Button>
        </div>
      </Card>

      {isOwner ? (
        <Card className="border border-[#F0C6C6] bg-[#FFF9F9]">
          <SectionTitle
            title="删除组织"
            hint="删除组织及全部业务数据。此操作不可撤销。"
            action={<Pill tone="danger">仅老板</Pill>}
          />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="min-w-0 text-[12px] leading-5 text-ink-3">
              将永久删除 {membership.organizationName} 的全部门店、排班、库存、销售、工资与
              上传文件；现有付费订阅会被取消。删除前请先导出组织数据。
            </p>
            <Button variant="danger" className="shrink-0" onClick={() => setOrgOpen(true)}>
              <Trash2 size={15} /> 删除组织
            </Button>
          </div>
        </Card>
      ) : null}

      <Modal
        open={accountOpen}
        onClose={closeAccountDialog}
        title="删除我的账号"
        footer={
          <div className="flex gap-2.5">
            <Button variant="ghost" size="lg" className="flex-1" onClick={closeAccountDialog}>
              取消
            </Button>
            <Button
              variant="danger"
              size="lg"
              className="flex-1"
              loading={deleteAccount.isPending}
              disabled={accountConfirmation !== 'DELETE' || !accountPassword}
              onClick={() => deleteAccount.mutate()}
            >
              永久删除账号
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-[12px] leading-5 text-ink-3">
            将删除 {session.user.email} 的登录账号。此操作不可撤销。
          </p>
          <Field label="当前密码">
            <Input
              type="password"
              value={accountPassword}
              onChange={(event) => setAccountPassword(event.target.value)}
              autoComplete="current-password"
            />
          </Field>
          <Field label="输入 DELETE 确认">
            <Input
              value={accountConfirmation}
              onChange={(event) => setAccountConfirmation(event.target.value)}
              autoComplete="off"
              placeholder="DELETE"
            />
          </Field>
          {deleteAccount.isError ? (
            <FormAlert message={errorMessage(deleteAccount.error)} />
          ) : null}
        </div>
      </Modal>

      <Modal
        open={orgOpen}
        onClose={closeOrgDialog}
        title="删除组织"
        footer={
          <div className="flex gap-2.5">
            <Button variant="ghost" size="lg" className="flex-1" onClick={closeOrgDialog}>
              取消
            </Button>
            <Button
              variant="danger"
              size="lg"
              className="flex-1"
              loading={deleteOrganization.isPending}
              disabled={
                orgConfirmation !== membership.organizationName || !orgPassword
              }
              onClick={() => deleteOrganization.mutate()}
            >
              永久删除组织
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <p className="text-[12px] leading-5 text-ink-3">
            将永久删除 <span className="font-semibold text-ink">{membership.organizationName}</span>{' '}
            及其全部业务数据和上传文件。请先导出需要保留的数据。
          </p>
          <Field label="当前密码">
            <Input
              type="password"
              value={orgPassword}
              onChange={(event) => setOrgPassword(event.target.value)}
              autoComplete="current-password"
            />
          </Field>
          <Field label={`输入组织名称确认：${membership.organizationName}`}>
            <Input
              value={orgConfirmation}
              onChange={(event) => setOrgConfirmation(event.target.value)}
              autoComplete="off"
              placeholder={membership.organizationName}
            />
          </Field>
          {deleteOrganization.isError ? (
            <FormAlert message={errorMessage(deleteOrganization.error)} />
          ) : null}
        </div>
      </Modal>
    </div>
  );
}
