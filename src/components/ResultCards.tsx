import type { ReactNode } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  Circle,
  Info,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import type { AlertItem, ResultCard, ScheduleDayView, TableCell } from '../types';
import { Pill, toneText } from './ui';

function severityStyle(severity: AlertItem['severity']) {
  switch (severity) {
    case 'success':
      return { icon: CheckCircle2, cls: 'text-success', bg: 'bg-[#E8F6EF]' };
    case 'warn':
      return { icon: AlertTriangle, cls: 'text-[#B97708]', bg: 'bg-[#FEF4E4]' };
    case 'danger':
      return { icon: AlertOctagon, cls: 'text-danger', bg: 'bg-[#FDECEC]' };
    default:
      return { icon: Info, cls: 'text-brand-deep', bg: 'bg-brand-soft' };
  }
}

function CardTitle({ children }: { children: ReactNode }) {
  return <div className="mb-2 text-[13px] font-bold text-ink">{children}</div>;
}

function cellNode(cell: TableCell): ReactNode {
  if (typeof cell === 'string') return <span className="text-ink">{cell}</span>;
  return <span className={toneText[cell.tone ?? 'default']}>{cell.text}</span>;
}

function DataTable({
  columns,
  rows,
  compare = false,
}: {
  columns: string[];
  rows: TableCell[][];
  compare?: boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left">
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c}
                className="whitespace-nowrap border-b border-line px-1.5 pb-1.5 text-[10px] font-semibold text-ink-3 first:pl-0 last:pr-0"
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="align-top">
              {row.map((cell, j) => (
                <td
                  key={j}
                  className={`border-b border-line/70 px-1.5 py-2 text-[12px] leading-[17px] first:pl-0 last:pr-0 ${
                    j === 0 ? 'font-semibold' : ''
                  } ${compare && j === 0 ? 'text-ink' : ''}`}
                >
                  {cellNode(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AlertList({ items }: { items: AlertItem[] }) {
  return (
    <div className="space-y-2.5">
      {items.map((item, i) => {
        const s = severityStyle(item.severity);
        const Icon = s.icon;
        return (
          <div key={i} className="flex items-start gap-2.5">
            <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${s.bg} ${s.cls}`}>
              <Icon size={14} strokeWidth={2.4} />
            </span>
            <div className="min-w-0">
              <div className="text-[13px] font-semibold leading-[18px] text-ink">{item.title}</div>
              {item.detail ? (
                <p className="mt-0.5 text-[11.5px] leading-[17px] text-ink-3">{item.detail}</p>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function ScheduleView({ days }: { days: ScheduleDayView[] }) {
  return (
    <div className="space-y-3">
      {days.map((day) => (
        <div key={day.date}>
          <div className="mb-1.5 flex items-center gap-2">
            <span className="text-[12px] font-bold text-ink">{day.label}</span>
            <span className="h-px flex-1 bg-line" />
            <span className="text-[10px] text-ink-3">{day.shifts.length} 个班次</span>
          </div>
          <div className="space-y-1.5">
            {day.shifts.map((shift, i) => (
              <div
                key={i}
                className={`flex items-center gap-2 rounded-[10px] px-2.5 py-1.5 ${
                  shift.conflict ? 'bg-[#FDECEC]' : shift.resolved ? 'bg-[#E8F6EF]' : 'bg-[#F7F6F3]'
                }`}
              >
                <span className="num w-[92px] shrink-0 text-[11.5px] font-medium text-ink-3">
                  {shift.time}
                </span>
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">
                  {shift.staff}
                  {shift.role ? <span className="ml-1 text-[10px] font-normal text-ink-3">{shift.role}</span> : null}
                </span>
                {shift.conflict ? (
                  <Pill tone="danger">冲突</Pill>
                ) : shift.resolved ? (
                  <Pill tone="success">
                    <BadgeCheck size={11} /> 已解决
                  </Pill>
                ) : (
                  <ShieldCheck size={14} className="text-success/70" />
                )}
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ResultCardView({ card }: { card: ResultCard }) {
  switch (card.kind) {
    case 'kpis':
      return (
        <div className={`grid gap-2 ${card.items.length === 1 ? 'grid-cols-1' : 'grid-cols-2'}`}>
          {card.items.map((item, i) => (
            <div
              key={i}
              className={`rounded-[13px] border border-line/60 bg-white px-3 py-2.5 shadow-sm ${
                card.items.length === 3 && i === 2 ? 'col-span-2' : ''
              }`}
            >
              <div className="truncate text-[10.5px] font-medium text-ink-3">{item.label}</div>
              <div className={`num mt-0.5 truncate text-[18px] font-bold leading-6 ${toneText[item.tone ?? 'default']}`}>
                {item.value}
              </div>
              {item.hint ? <div className="truncate text-[10px] text-ink-3">{item.hint}</div> : null}
            </div>
          ))}
        </div>
      );

    case 'alerts':
      return (
        <div className="rounded-card border border-line/60 bg-white p-3.5 shadow-sm">
          {card.title ? <CardTitle>{card.title}</CardTitle> : null}
          <AlertList items={card.items} />
        </div>
      );

    case 'table':
      return (
        <div className="rounded-card border border-line/60 bg-white p-3.5 shadow-sm">
          {card.title ? <CardTitle>{card.title}</CardTitle> : null}
          <DataTable columns={card.columns} rows={card.rows} />
          {card.note ? <p className="mt-2 text-[10.5px] leading-4 text-ink-3">{card.note}</p> : null}
        </div>
      );

    case 'compare':
      return (
        <div className="rounded-card border border-line/60 bg-white p-3.5 shadow-sm">
          {card.title ? <CardTitle>{card.title}</CardTitle> : null}
          <div className="space-y-1">
            {card.rows.map((row, i) => (
              <div
                key={i}
                className={`grid grid-cols-[1.1fr_repeat(${card.columns.length - 1},1fr)] items-center gap-1 rounded-[9px] px-1.5 py-1.5 ${
                  row.highlight ? 'bg-brand-soft' : ''
                }`}
              >
                <span className="flex items-center gap-1 text-[12px] font-bold text-ink">
                  {row.highlight ? <AlertTriangle size={12} className="text-danger" /> : null}
                  {row.name}
                </span>
                {row.values.map((v, j) => (
                  <span key={j} className={`num text-right text-[11.5px] ${typeof v === 'string' ? 'text-ink' : toneText[v.tone ?? 'default']}`}>
                    {typeof v === 'string' ? v : v.text}
                  </span>
                ))}
              </div>
            ))}
          </div>
          {card.note ? <p className="mt-2 text-[10.5px] leading-4 text-ink-3">{card.note}</p> : null}
        </div>
      );

    case 'schedule':
      return (
        <div className="rounded-card border border-line/60 bg-white p-3.5 shadow-sm">
          {card.title ? <CardTitle>{card.title}</CardTitle> : null}
          <ScheduleView days={card.days} />
          {card.note ? <p className="mt-2.5 text-[10.5px] leading-4 text-ink-3">{card.note}</p> : null}
        </div>
      );

    case 'steps':
      return (
        <div className="rounded-card border border-line/60 bg-white p-3.5 shadow-sm">
          {card.title ? <CardTitle>{card.title}</CardTitle> : null}
          <div className="space-y-0">
            {card.steps.map((step, i) => (
              <div key={i} className="flex gap-2.5">
                <div className="flex flex-col items-center">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                      step.status === 'done'
                        ? 'bg-success text-white'
                        : step.status === 'active'
                          ? 'bg-brand text-white'
                          : 'bg-[#EFEDE8] text-ink-3'
                    }`}
                  >
                    {step.status === 'done' ? <CheckCircle2 size={14} /> : i + 1}
                  </span>
                  {i < card.steps.length - 1 ? <span className="my-1 h-5 w-px bg-line" /> : null}
                </div>
                <div className={`${i < card.steps.length - 1 ? 'pb-1' : ''}`}>
                  <div className="text-[13px] font-semibold leading-6 text-ink">{step.title}</div>
                  <p className="-mt-0.5 text-[11.5px] leading-[17px] text-ink-3">{step.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      );

    case 'payables':
      return (
        <div className="rounded-card border border-line/60 bg-white p-3.5 shadow-sm">
          {card.title ? <CardTitle>{card.title}</CardTitle> : null}
          <div className="space-y-1.5">
            {card.items.map((item, i) => (
              <div key={i} className="flex items-center gap-2 rounded-[10px] bg-[#F8F7F4] px-2.5 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12.5px] font-semibold text-ink">{item.supplier}</div>
                  <div className="text-[10.5px] text-ink-3">{item.due} 到期</div>
                </div>
                <div className="text-right">
                  <div className={`num text-[13px] font-bold ${item.paid ? 'text-ink-3 line-through' : 'text-ink'}`}>
                    {item.amount}
                  </div>
                  {item.paid ? (
                    <span className="text-[10px] font-semibold text-success">已付</span>
                  ) : item.discount ? (
                    <span className="text-[10px] font-semibold text-success">{item.discount}</span>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2">
            <span className="text-[11px] font-medium text-ink-3">待付合计</span>
            <span className="num text-[17px] font-bold text-danger">{card.total}</span>
          </div>
          {card.note ? <p className="mt-1.5 text-[10.5px] leading-4 text-ink-3">{card.note}</p> : null}
        </div>
      );

    case 'diff':
      return (
        <div className="rounded-card border border-line/60 bg-white p-3.5 shadow-sm">
          {card.title ? <CardTitle>{card.title}</CardTitle> : null}
          <div className="mb-3 grid grid-cols-3 gap-2">
            <div className="rounded-[11px] bg-[#F7F6F3] px-2 py-2">
              <div className="text-[10px] text-ink-3">应收</div>
              <div className="num mt-0.5 text-[14px] font-bold text-ink">{card.receivable}</div>
            </div>
            <div className="rounded-[11px] bg-[#F7F6F3] px-2 py-2">
              <div className="text-[10px] text-ink-3">实到</div>
              <div className="num mt-0.5 text-[14px] font-bold text-ink">{card.received}</div>
            </div>
            <div className="rounded-[11px] bg-[#FDECEC] px-2 py-2">
              <div className="text-[10px] text-danger/80">差额</div>
              <div className="num mt-0.5 text-[14px] font-bold text-danger">{card.delta}</div>
            </div>
          </div>
          <div className="space-y-2">
            {card.items.map((item, i) => (
              <div key={i} className="flex items-start gap-2">
                {item.fixed ? (
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-success" />
                ) : (
                  <AlertTriangle size={15} className="mt-0.5 shrink-0 text-danger" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-semibold text-ink">{item.label}</span>
                    <span className={`num text-[12px] font-semibold ${item.fixed ? 'text-ink-3' : 'text-danger'}`}>
                      {item.amount}
                    </span>
                  </div>
                  <p className="text-[11px] leading-[16px] text-ink-3">{item.explain}</p>
                </div>
              </div>
            ))}
          </div>
          {card.note ? <p className="mt-2 text-[10.5px] leading-4 text-ink-3">{card.note}</p> : null}
        </div>
      );

    case 'bullets':
      return (
        <div className="rounded-card border border-line/60 bg-white p-3.5 shadow-sm">
          {card.title ? <CardTitle>{card.title}</CardTitle> : null}
          <ul className="space-y-1.5">
            {card.items.map((item, i) => (
              <li key={i} className="flex items-start gap-2 text-[12px] leading-[18px] text-ink">
                <Circle size={6} className="mt-[5px] shrink-0 fill-brand text-brand" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      );

    case 'quote':
      return (
        <div className="rounded-card bg-gradient-to-br from-brand-soft to-[#FFF8F2] p-4">
          {card.title ? <div className="mb-1 text-[11px] font-semibold text-brand-deep">{card.title}</div> : null}
          <div className="flex items-start gap-2">
            <Sparkles size={16} className="mt-0.5 shrink-0 text-brand" />
            <p className="text-[14px] font-semibold leading-[21px] text-ink">{card.text}</p>
          </div>
          {card.sub ? <p className="mt-1.5 pl-6 text-[11px] text-ink-3">{card.sub}</p> : null}
        </div>
      );

    default:
      return null;
  }
}

export function ResultCards({ cards }: { cards: ResultCard[] }) {
  return (
    <div className="space-y-2.5">
      {cards.map((card, i) => (
        <div key={i} className="animate-fade" style={{ animationDelay: `${i * 45}ms` }}>
          <ResultCardView card={card} />
        </div>
      ))}
      <div className="flex items-center gap-1.5 pt-0.5 text-[10px] text-ink-3">
        <ArrowRight size={11} className="text-ink-3" />
        以上数据来自 POS / 外卖平台 / 库存与班表的 mock 数据
      </div>
    </div>
  );
}
