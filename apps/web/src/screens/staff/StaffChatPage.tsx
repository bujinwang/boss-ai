import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, BellRing, CheckCircle2, MessageSquare, Mic, MicOff, Send } from 'lucide-react';
import type { ChatMessage } from '@bossai/shared';
import { useSession } from '../../auth/session';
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
  Segmented,
  Spinner,
  Textarea,
  cls,
} from '../../components/ui';
import { notificationTypeLabel, queryErrorMessage } from './staffHelpers';

type ChatTab = 'chat' | 'notifications';

interface ChatResponse {
  messages: ChatMessage[];
}

interface NotificationItem {
  id: string;
  type: string;
  payload: Record<string, unknown> | null;
  readAt: string | null;
  createdAt: string;
}

interface NotificationsResponse {
  notifications: NotificationItem[];
}

function notificationText(notification: NotificationItem): string | null {
  const payload = notification.payload;
  if (!payload) return null;
  for (const key of ['title', 'message', 'body', 'detail']) {
    const value = payload[key];
    if (typeof value === 'string' && value.trim().length > 0) return value;
  }
  return null;
}

export function StaffChatPage() {
  const storeId = useAppStore((s) => s.activeStoreId);
  const activeOrgId = useAppStore((s) => s.activeOrgId);
  const showToast = useAppStore((s) => s.showToast);
  const queryClient = useQueryClient();
  const session = useSession();

  const [tab, setTab] = useState<ChatTab>('chat');
  const [draft, setDraft] = useState('');
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);

  const chatKey = ['staff-chat', storeId] as const;
  const notificationsKey = ['notifications', activeOrgId] as const;

  const chatQuery = useQuery({
    queryKey: chatKey,
    queryFn: () => api<ChatResponse>(`/stores/${storeId}/chat?limit=50`),
    enabled: Boolean(storeId),
  });

  const notificationsQuery = useQuery({
    queryKey: notificationsKey,
    queryFn: () => api<NotificationsResponse>('/notifications'),
    enabled: Boolean(activeOrgId),
  });

  const sendMessage = useMutation({
    mutationFn: (body: string) =>
      api<{ message: ChatMessage }>(`/stores/${storeId}/chat`, {
        method: 'POST',
        body: { body },
      }),
    onMutate: async (body) => {
      await queryClient.cancelQueries({ queryKey: chatKey });
      const previous = queryClient.getQueryData<ChatResponse>(chatKey);
      const optimistic: ChatMessage = {
        id: `optimistic-${Date.now()}`,
        storeId: storeId ?? '',
        senderName: session?.user.name ?? '我',
        senderUserId: session?.user.id ?? null,
        senderStaffId: null,
        body,
        audioFileId: null,
        createdAt: new Date().toISOString(),
      };
      queryClient.setQueryData<ChatResponse>(chatKey, (current) => ({
        messages: [...(current?.messages ?? []), optimistic],
      }));
      return { previous };
    },
    onError: (error, body, context) => {
      if (context?.previous) {
        queryClient.setQueryData<ChatResponse>(chatKey, context.previous);
      }
      setDraft((current) => (current.trim().length === 0 ? body : current));
      showToast(queryErrorMessage(error), 'danger');
    },
    onSuccess: () => showToast('已发送', 'success'),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: chatKey });
    },
  });

  const markRead = useMutation({
    mutationFn: (notificationId: string) =>
      api<{ ok: true }>(`/notifications/${notificationId}/read`, { method: 'POST' }),
    onSuccess: () => {
      showToast('已标记为已读', 'success');
      void queryClient.invalidateQueries({ queryKey: notificationsKey });
    },
    onError: (error) => showToast(queryErrorMessage(error), 'danger'),
  });

  const messages = chatQuery.data?.messages ?? [];
  const notifications = notificationsQuery.data?.notifications ?? [];
  const unreadCount = notifications.filter((notification) => !notification.readAt).length;
  const ownUserId = session?.user.id ?? null;

  useEffect(() => {
    if (tab !== 'chat' || messages.length === 0) return;
    bottomRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [tab, messages.length]);

  useEffect(
    () => () => {
      const recognition = recognitionRef.current;
      if (!recognition) return;
      recognition.onend = null;
      recognition.onerror = null;
      recognition.onresult = null;
      recognition.abort();
    },
    [],
  );

  const stopListening = () => {
    recognitionRef.current?.stop();
    setListening(false);
  };

  const startListening = () => {
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Recognition) {
      showToast('当前浏览器不支持语音输入，请使用文字输入。');
      return;
    }
    const recognition = new Recognition();
    recognition.lang = 'zh-CN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.continuous = false;
    recognition.onstart = () => setListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? '';
      if (!transcript.trim()) return;
      setDraft((current) =>
        `${current}${current.trim().length > 0 ? ' ' : ''}${transcript}`.slice(0, 2000),
      );
    };
    recognition.onerror = (event) => {
      setListening(false);
      showToast(
        event.error === 'not-allowed'
          ? '麦克风权限被拒绝，请在浏览器设置中开启。'
          : '语音识别失败，请改用文字输入。',
        'danger',
      );
    };
    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      setListening(false);
      recognitionRef.current = null;
      showToast('无法启动语音输入，请使用文字输入。', 'danger');
    }
  };

  const toggleListening = () => {
    if (listening) {
      stopListening();
      return;
    }
    startListening();
  };

  const handleSend = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const body = draft.trim();
    if (!body || !storeId || sendMessage.isPending) return;
    setDraft('');
    sendMessage.mutate(body);
  };

  const hasConversation = messages.length > 0;

  return (
    <div>
      <PageHeader
        title="门店沟通"
        subtitle="和店长、同事同步门店事项，重要通知会集中显示。"
      />

      <Segmented<ChatTab>
        options={[
          { value: 'chat', label: '门店沟通' },
          {
            value: 'notifications',
            label: unreadCount > 0 ? `通知 ${unreadCount}` : '通知',
          },
        ]}
        value={tab}
        onChange={setTab}
        className="mb-4 max-w-xs"
      />

      {tab === 'chat' ? (
        <div>
          {unreadCount > 0 ? (
            <Card className="mb-3 flex items-center gap-3">
              <IconBadge tone="info">
                <BellRing size={17} />
              </IconBadge>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-ink">
                  你有 {unreadCount} 条未读通知
                </div>
                <div className="text-[11px] text-ink-3">排班、任务和换班结果都在通知里。</div>
              </div>
              <Button variant="soft" size="md" onClick={() => setTab('notifications')}>
                查看
              </Button>
            </Card>
          ) : null}

          {!storeId ? (
            <EmptyState
              icon={<MessageSquare size={20} />}
              title="请先选择门店"
              hint="切换门店后再进入门店沟通。"
            />
          ) : chatQuery.isError && !chatQuery.data ? (
            <ErrorState
              message={queryErrorMessage(chatQuery.error)}
              onRetry={() => void chatQuery.refetch()}
            />
          ) : chatQuery.isLoading ? (
            <Spinner label="正在加载消息…" />
          ) : (
            <>
              <Card>
                {hasConversation ? (
                  <div className="space-y-3">
                    {messages.map((message) => {
                      const own = Boolean(ownUserId && message.senderUserId === ownUserId);
                      return (
                        <div
                          key={message.id}
                          className={cls('flex flex-col', own ? 'items-end' : 'items-start')}
                        >
                          {!own ? (
                            <div className="mb-0.5 px-1 text-[11px] font-medium text-ink-3">
                              {message.senderName}
                            </div>
                          ) : null}
                          <div
                            className={cls(
                              'max-w-[85%] whitespace-pre-wrap break-words rounded-[14px] px-3 py-2 text-[13.5px] leading-5',
                              own
                                ? 'rounded-br-[4px] bg-brand text-white'
                                : 'rounded-bl-[4px] bg-[#F4F2EE] text-ink',
                            )}
                          >
                            {message.body}
                          </div>
                          <div className="mt-0.5 px-1 text-[10.5px] text-ink-3">
                            {formatDateTime(message.createdAt)}
                          </div>
                        </div>
                      );
                    })}
                    <div ref={bottomRef} />
                  </div>
                ) : (
                  <EmptyState
                    icon={<MessageSquare size={20} />}
                    title="还没有消息"
                    hint="发送第一条消息，和店长、同事同步门店事项。"
                  />
                )}
              </Card>

              <form onSubmit={handleSend} className="mt-3">
                <div className="flex items-end gap-2">
                  <Textarea
                    rows={2}
                    maxLength={2000}
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    placeholder="输入消息…"
                    aria-label="消息内容"
                    className="min-h-[52px]"
                  />
                  <Button
                    type="submit"
                    size="md"
                    aria-label="发送消息"
                    className="h-11 w-11 shrink-0 px-0"
                    loading={sendMessage.isPending}
                    disabled={!draft.trim() || sendMessage.isPending}
                  >
                    {sendMessage.isPending ? null : <Send size={17} />}
                  </Button>
                </div>
                <div className="mt-1.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={toggleListening}
                    aria-label={listening ? '停止语音输入' : '语音输入'}
                    aria-pressed={listening}
                    className={cls(
                      'press inline-flex h-11 items-center gap-1.5 rounded-[12px] border px-3 text-[12.5px] font-semibold',
                      listening
                        ? 'border-brand bg-brand-soft text-brand-deep'
                        : 'border-line bg-white text-ink-3',
                    )}
                  >
                    {listening ? <MicOff size={15} /> : <Mic size={15} />}
                    {listening ? '停止' : '语音输入'}
                  </button>
                  <span className="text-[10.5px] text-ink-3">{draft.length}/2000</span>
                </div>
                <p className="mt-1 text-[10.5px] leading-4 text-ink-3">
                  {speechSupported
                    ? listening
                      ? '正在聆听，说完后会自动填入输入框。'
                      : '语音输入仅在浏览器支持时可用，也可直接使用文字输入。'
                    : '当前浏览器不支持语音输入，请使用文字输入。'}
                </p>
              </form>
            </>
          )}
        </div>
      ) : (
        <div>
          {!activeOrgId ? (
            <EmptyState
              icon={<Bell size={20} />}
              title="暂无可显示的通知"
              hint="登录并加入门店后，通知会显示在这里。"
            />
          ) : notificationsQuery.isError && !notificationsQuery.data ? (
            <ErrorState
              message={queryErrorMessage(notificationsQuery.error)}
              onRetry={() => void notificationsQuery.refetch()}
            />
          ) : notificationsQuery.isLoading ? (
            <Spinner label="正在加载通知…" />
          ) : notifications.length === 0 ? (
            <EmptyState
              icon={<Bell size={20} />}
              title="暂无通知"
              hint="排班、任务和换班结果的通知会显示在这里。"
            />
          ) : (
            <div className="space-y-2">
              {notifications.map((notification) => {
                const unread = !notification.readAt;
                const detail = notificationText(notification);
                const marking =
                  markRead.isPending && markRead.variables === notification.id;
                return (
                  <Card
                    key={notification.id}
                    className={cls('p-4', unread && 'border-l-4 border-brand')}
                  >
                    <div className="flex items-start gap-3">
                      <IconBadge tone={unread ? 'info' : 'default'}>
                        <Bell size={17} />
                      </IconBadge>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-[13px] font-semibold text-ink">
                            {notificationTypeLabel(notification.type)}
                          </div>
                          {unread ? (
                            <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-brand" />
                          ) : null}
                        </div>
                        {detail ? (
                          <p className="mt-1 text-small leading-5 text-ink-3">{detail}</p>
                        ) : null}
                        <div className="mt-1 text-[10.5px] text-ink-3">
                          {formatDateTime(notification.createdAt)}
                          {notification.readAt ? ' · 已读' : ' · 未读'}
                        </div>
                        {unread ? (
                          <Button
                            variant="ghost"
                            size="md"
                            className="mt-2"
                            loading={marking}
                            disabled={marking}
                            onClick={() => markRead.mutate(notification.id)}
                          >
                            <CheckCircle2 size={15} />
                            标记已读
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
      )}
    </div>
  );
}
