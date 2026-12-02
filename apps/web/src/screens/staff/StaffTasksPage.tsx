import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  RefreshCw,
  UserRound,
} from 'lucide-react';
import type { Task } from '@bossai/shared';
import { useAppStore } from '../../store/appStore';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconBadge,
  PageHeader,
  Pill,
  ProgressBar,
  Segmented,
  Spinner,
  cls,
} from '../../components/ui';
import {
  TASK_KIND_LABELS,
  TASK_KIND_TONES,
  queryErrorMessage,
} from './staffHelpers';

type TaskFilter = 'open' | 'all';

interface TasksResponse {
  tasks: Task[];
}

export function StaffTasksPage() {
  const storeId = useAppStore((s) => s.activeStoreId);
  const showToast = useAppStore((s) => s.showToast);
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<TaskFilter>('open');

  const listQuery = useQuery({
    queryKey: ['staff-tasks', storeId, filter],
    queryFn: () => api<TasksResponse>(`/stores/${storeId}/tasks?status=${filter}`),
    enabled: Boolean(storeId),
  });

  const allQuery = useQuery({
    queryKey: ['staff-tasks', storeId, 'all'],
    queryFn: () => api<TasksResponse>(`/stores/${storeId}/tasks?status=all`),
    enabled: Boolean(storeId),
  });

  const completeMutation = useMutation({
    mutationFn: (taskId: string) =>
      api<{ task: Task }>(`/tasks/${taskId}/complete`, { method: 'PATCH' }),
    onSuccess: () => {
      showToast('任务已完成', 'success');
      void queryClient.invalidateQueries({ queryKey: ['staff-tasks', storeId] });
    },
    onError: (error) => showToast(queryErrorMessage(error), 'danger'),
  });

  const allTasks = allQuery.data?.tasks ?? [];
  const total = allTasks.length;
  const doneCount = allTasks.filter((task) => task.completedAt).length;
  const openCount = total - doneCount;
  const progress = total === 0 ? 0 : Math.round((doneCount / total) * 100);
  const tasks = listQuery.data?.tasks ?? [];

  if (allQuery.isError && !allQuery.data) {
    return (
      <div>
        <PageHeader title="我的任务" subtitle="完成分配给你的备料、清洁和盘点。" />
        <ErrorState
          message={queryErrorMessage(allQuery.error)}
          onRetry={() => void allQuery.refetch()}
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="我的任务"
        subtitle="完成分配给你的备料、清洁和盘点，进度会自动更新。"
      />

      <Card className="mb-3">
        <div className="flex items-end justify-between gap-3">
          <div>
            <div className="text-[12px] text-ink-3">完成进度</div>
            <div className="num mt-0.5 text-[24px] font-bold text-ink">
              {doneCount} / {total}
            </div>
          </div>
          <div className="text-right">
            <div className="num text-[13px] font-semibold text-ink">
              {total === 0 ? '暂无任务' : `${progress}%`}
            </div>
            <div className="text-[11px] text-ink-3">已完成</div>
          </div>
        </div>
        <div className="mt-3">
          <ProgressBar
            value={progress}
            tone={total > 0 && progress === 100 ? 'success' : 'info'}
          />
        </div>
        <div className="mt-2 flex gap-4 text-[11px] text-ink-3">
          <span>待办 {openCount}</span>
          <span>已完成 {doneCount}</span>
        </div>
      </Card>

      <Segmented<TaskFilter>
        options={[
          { value: 'open', label: `待办 ${openCount}` },
          { value: 'all', label: `全部 ${total}` },
        ]}
        value={filter}
        onChange={setFilter}
        className="mb-4 max-w-xs"
      />

      {listQuery.isError && !listQuery.data ? (
        <ErrorState
          message={queryErrorMessage(listQuery.error)}
          onRetry={() => void listQuery.refetch()}
        />
      ) : listQuery.isLoading ? (
        <Spinner label="正在加载任务…" />
      ) : tasks.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 size={20} />}
          title={filter === 'open' ? '当前没有未完成的待办' : '还没有分配给你的任务'}
          hint={
            filter === 'open'
              ? total > 0
                ? `已完成 ${doneCount} 项任务，新的任务会显示在这里。`
                : '店长指派任务后会显示在这里。'
              : '店长指派任务后会显示在这里。'
          }
          action={
            <Button
              variant="ghost"
              size="md"
              onClick={() => {
                void listQuery.refetch();
                void allQuery.refetch();
              }}
            >
              <RefreshCw size={15} />
              刷新
            </Button>
          }
        />
      ) : (
        <div className="space-y-2">
          {tasks.map((task) => {
            const kindTone = TASK_KIND_TONES[task.kind];
            const overdue =
              Boolean(task.dueAt) &&
              !task.completedAt &&
              new Date(task.dueAt as string).getTime() < Date.now();
            const completing =
              completeMutation.isPending && completeMutation.variables === task.id;
            return (
              <Card key={task.id} className="p-4">
                <div className="flex items-start gap-3">
                  <IconBadge tone={kindTone}>
                    <ClipboardCheck size={17} />
                  </IconBadge>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div
                        className={cls(
                          'text-[14px] font-semibold text-ink',
                          task.completedAt && 'text-ink-3 line-through',
                        )}
                      >
                        {task.title}
                      </div>
                      <Pill tone={kindTone}>{TASK_KIND_LABELS[task.kind]}</Pill>
                    </div>

                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-ink-3">
                      <span className="inline-flex items-center gap-1">
                        <Clock size={12} />
                        {task.dueAt ? `截止 ${formatDateTime(task.dueAt)}` : '无截止时间'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <UserRound size={12} />
                        {task.assigneeName ?? '未指派'}
                      </span>
                    </div>

                    {overdue ? (
                      <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-danger">
                        <AlertTriangle size={12} />
                        已逾期
                      </div>
                    ) : null}

                    {task.completedAt ? (
                      <div className="mt-1 inline-flex items-center gap-1 text-[11px] text-success">
                        <CheckCircle2 size={12} />
                        已完成 {formatDateTime(task.completedAt)}
                      </div>
                    ) : null}

                    {!task.completedAt ? (
                      <Button
                        size="md"
                        className="mt-3 w-full sm:w-auto"
                        loading={completing}
                        disabled={completing}
                        onClick={() => completeMutation.mutate(task.id)}
                      >
                        <CheckCircle2 size={15} />
                        标记完成
                      </Button>
                    ) : null}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
