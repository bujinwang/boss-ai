import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ReceiptText, UserRound } from 'lucide-react';
import type { PayrollRun, Staff } from '@bossai/shared';
import { api, errorMessage } from '../../lib/api';
import { useAppStore } from '../../store/appStore';
import {
  formatCad,
  formatDateFull,
  formatDateTime,
  formatHours,
  todayIso,
} from '../../lib/format';
import {
  Card,
  EmptyState,
  ErrorState,
  Field,
  PageHeader,
  Pill,
  SectionTitle,
  Select,
  Spinner,
  Stat,
} from '../../components/ui';

type PayrollStatus = PayrollRun['status'];

const STATUS_LABEL: Record<PayrollStatus, string> = {
  draft: '草稿',
  approved: '已审批',
  paid: '已支付',
};

const STATUS_TONE: Record<PayrollStatus, 'warn' | 'success' | 'info'> = {
  draft: 'warn',
  approved: 'success',
  paid: 'info',
};

export function StaffPayrollPage() {
  const storeId = useAppStore((s) => s.activeStoreId);
  const activeOrgId = useAppStore((s) => s.activeOrgId);
  const currentYear = Number(todayIso().slice(0, 4));
  const [year, setYear] = useState(String(currentYear));

  const yearOptions: number[] = [];
  for (let candidate = currentYear + 1; candidate >= 2020; candidate -= 1) {
    yearOptions.push(candidate);
  }

  const profileQuery = useQuery({
    queryKey: ['me-staff', activeOrgId],
    queryFn: () => api<{ staff: Staff | null }>('/me/staff'),
  });

  const profile = profileQuery.data?.staff ?? null;
  const payrollStoreId = profile?.storeId ?? storeId;

  const runsQuery = useQuery({
    queryKey: ['staff-payroll-runs', payrollStoreId, year],
    queryFn: () =>
      api<{ payrollRuns: PayrollRun[] }>(`/stores/${payrollStoreId}/payroll/runs?year=${year}`),
    enabled: Boolean(payrollStoreId) && Boolean(profile),
  });

  const header = (
    <PageHeader
      title="我的工资"
      subtitle="查看自己的工时、应发、代扣与实发金额。"
    />
  );

  if (profileQuery.isLoading) {
    return (
      <div>
        {header}
        <Spinner label="正在读取员工档案…" />
      </div>
    );
  }

  if (profileQuery.isError) {
    return (
      <div>
        {header}
        <ErrorState
          message={errorMessage(profileQuery.error)}
          onRetry={() => void profileQuery.refetch()}
        />
      </div>
    );
  }

  if (!profile) {
    return (
      <div>
        {header}
        <EmptyState
          icon={<UserRound size={20} />}
          title="还没有员工档案"
          hint="请联系店长把你的账号加入员工档案，之后就能在这里查看工资单。"
        />
      </div>
    );
  }

  const runs = runsQuery.data?.payrollRuns ?? [];
  const visibleRuns = runs
    .map((run) => ({
      run,
      line: run.lines.find((line) => line.staffId === profile.id) ?? run.lines[0] ?? null,
    }))
    .filter((entry): entry is { run: PayrollRun; line: PayrollRun['lines'][number] } =>
      Boolean(entry.line),
    );

  return (
    <div>
      {header}

      <div className="mb-4 flex items-start gap-2.5 rounded-[13px] border border-[#F3D9A4] bg-[#FEF4E4] p-3.5 text-[12.5px] leading-5 text-[#7A4E00]">
        <AlertTriangle size={16} className="mt-0.5 shrink-0" />
        <div>
          工资单金额由门店按 CRA 估算生成，用于核对工时与代扣。
          <span className="font-semibold">如与工资条不一致，请联系店长；发放日期以门店通知为准。</span>
        </div>
      </div>

      <Card className="mb-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[16px] font-bold text-brand-deep">
            {profile.name.slice(0, 1)}
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[15px] font-bold text-ink">{profile.name}</div>
            <div className="mt-0.5 truncate text-[11.5px] text-ink-3">
              {profile.position} · 员工档案已连接
            </div>
          </div>
          <Pill tone="success">在职</Pill>
        </div>
      </Card>

      <div className="mb-3 flex flex-wrap items-end justify-between gap-3">
        <SectionTitle title="我的工资单" hint="由店长生成后显示" />
        <Field label="年度">
          <Select value={year} onChange={(event) => setYear(event.target.value)}>
            {yearOptions.map((option) => (
              <option key={option} value={String(option)}>
                {option} 年
              </option>
            ))}
          </Select>
        </Field>
      </div>

      {runsQuery.isLoading ? (
        <Spinner label="正在读取工资单…" />
      ) : runsQuery.isError ? (
        <ErrorState
          message={errorMessage(runsQuery.error)}
          onRetry={() => void runsQuery.refetch()}
        />
      ) : visibleRuns.length === 0 ? (
        <EmptyState
          icon={<ReceiptText size={20} />}
          title={`${year} 年还没有工资单`}
          hint="工资单生成后会显示在这里。如有疑问，请联系店长确认。"
        />
      ) : (
        <div className="space-y-3">
          {visibleRuns.map(({ run, line }) => (
            <Card key={run.id}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[14px] font-bold leading-5 text-ink">
                    {formatDateFull(run.periodStart)} – {formatDateFull(run.periodEnd)}
                  </div>
                  <div className="mt-0.5 text-[11.5px] leading-5 text-ink-3">
                    {run.taxYear} 税年 · 生成于 {formatDateTime(run.createdAt)}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <Pill tone={STATUS_TONE[run.status]}>{STATUS_LABEL[run.status]}</Pill>
                  {run.provisionalRates ? <Pill tone="warn">临时税率</Pill> : null}
                </div>
              </div>

              {run.provisionalRates ? (
                <div className="mt-3 flex items-start gap-2 rounded-[11px] bg-[#FEF4E4] p-3 text-[12px] leading-5 text-[#7A4E00]">
                  <AlertTriangle size={14} className="mt-0.5 shrink-0" />
                  <span>
                    {run.taxYear} 年税率尚未确认，当前按最近已发布税率估算；实际金额以门店和
                    CRA 复核结果为准。
                  </span>
                </div>
              ) : null}

              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label="工时" value={formatHours(line.hours)} />
                <Stat label="应发" value={formatCad(line.grossCents)} />
                <Stat
                  label="代扣合计"
                  value={formatCad(line.grossCents - line.netCents)}
                  tone="warn"
                />
                <Stat label="实发" value={formatCad(line.netCents)} tone="success" />
              </div>

              {line.overtimeHours > 0 ? (
                <div className="mt-2 rounded-[11px] bg-[#FEF4E4] px-3 py-2 text-[12px] leading-5 text-[#7A4E00]">
                  其中加班 {formatHours(line.overtimeHours)}（正常工时{' '}
                  {formatHours(line.regularHours)}），已按 1.5× 计入应发，加班补贴{' '}
                  {formatCad(line.overtimePremiumCents)}。
                </div>
              ) : null}

              <div className="mt-3 rounded-[12px] bg-[#FBFAF8] p-3">
                <div className="mb-1.5 text-[12px] font-semibold text-ink">代扣明细</div>
                <dl className="grid grid-cols-1 gap-x-5 gap-y-1 text-[12px] sm:grid-cols-2">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-ink-3">CPP</dt>
                    <dd className="num font-medium text-ink">{formatCad(line.cppCents)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-ink-3">EI</dt>
                    <dd className="num font-medium text-ink">{formatCad(line.eiCents)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-ink-3">联邦所得税</dt>
                    <dd className="num font-medium text-ink">{formatCad(line.federalTaxCents)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-ink-3">阿省省税</dt>
                    <dd className="num font-medium text-ink">
                      {formatCad(line.provincialTaxCents)}
                    </dd>
                  </div>
                </dl>
              </div>

              {line.warnings.length > 0 ? (
                <div className="mt-2 rounded-[11px] bg-[#FEF4E4] p-3 text-[12px] leading-5 text-[#7A4E00]">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle size={14} />
                    需要注意
                  </div>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {line.warnings.map((warning, index) => (
                      <li key={`${line.id}-${index}`}>{warning}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}

      <p className="mt-4 text-[11px] leading-5 text-ink-3">
        只显示你本人的工资明细。工资单状态由门店审批，如有疑问请联系店长。
      </p>
    </div>
  );
}
