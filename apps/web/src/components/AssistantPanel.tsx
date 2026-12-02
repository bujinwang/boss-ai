import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Check,
  Loader2,
  Mic,
  Plus,
  Send,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { AiProposal, SessionResponse } from '@bossai/shared';
import { api, ApiError, errorMessage } from '../lib/api';
import { useActiveMembership, useAppStore } from '../store/appStore';
import { Button, Pill, cls } from './ui';

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  proposals?: AiProposal[];
}

interface AssistantResponse {
  threadId: string;
  message: { id: string; role: 'assistant'; content: string; createdAt: string };
  proposals: AiProposal[];
}

const OWNER_SUGGESTIONS = [
  { label: '今天经营怎么样', prompt: '今天经营怎么样？' },
  { label: '哪些库存要补', prompt: '哪些库存需要补货？' },
  { label: '今天钱对得上吗', prompt: '今天收的钱对得上吗？' },
  { label: '这周谁上班', prompt: '这周谁上班？' },
];

const STAFF_SUGGESTIONS = [
  { label: '我今天几点上班', prompt: '我今天几点上班？' },
  { label: '我有哪些任务', prompt: '我今天有哪些任务？' },
  { label: '群里有什么待办', prompt: '群里有什么需要处理的事？' },
];

export function AssistantPanel({ session }: { session: SessionResponse }) {
  const open = useAppStore((s) => s.assistantOpen);
  const close = useAppStore((s) => s.closeAssistant);
  const activeStoreId = useAppStore((s) => s.activeStoreId);
  const activeOrgId = useAppStore((s) => s.activeOrgId);
  const showToast = useAppStore((s) => s.showToast);
  const membership = useActiveMembership(session);
  const queryClient = useQueryClient();

  const [items, setItems] = useState<ChatItem[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [deciding, setDeciding] = useState<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  const staff = membership?.role === 'staff';
  const suggestions = staff ? STAFF_SUGGESTIONS : OWNER_SUGGESTIONS;

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 120);
    return () => window.clearTimeout(timer);
  }, [open]);

  // A thread is bound to one store/org on the server; never carry a previous
  // store's conversation into a newly selected store.
  useEffect(() => {
    setItems([]);
    setThreadId(null);
    setError(null);
  }, [activeOrgId, activeStoreId]);

  useEffect(() => {
    if (!open) {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      setListening(false);
    }
  }, [open]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  }, [items, loading]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, close]);

  useEffect(
    () => () => {
      recognitionRef.current?.abort();
    },
    [],
  );

  if (!open) return null;

  async function send(text: string) {
    const message = text.trim();
    if (!message || loading) return;
    setInput('');
    setError(null);
    const userItem: ChatItem = { id: `local-${Date.now()}`, role: 'user', content: message };
    setItems((prev) => [...prev, userItem]);
    setLoading(true);
    try {
      const response = await api<AssistantResponse>('/assistant/messages', {
        method: 'POST',
        body: {
          message,
          ...(threadId ? { threadId } : {}),
          ...(activeStoreId ? { storeId: activeStoreId } : {}),
        },
      });
      setThreadId(response.threadId);
      setItems((prev) => [
        ...prev,
        {
          id: response.message.id,
          role: 'assistant',
          content: response.message.content,
          proposals: response.proposals,
        },
      ]);
    } catch (err) {
      if (err instanceof ApiError && err.status === 503) {
        setError('AI 助手尚未配置。请管理员设置 ANTHROPIC_API_KEY 后重启服务。');
      } else {
        setError(errorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }

  async function decide(proposalId: string, decision: 'confirm' | 'reject') {
    setDeciding(proposalId);
    try {
      const result = await api<{ proposal: AiProposal }>(
        `/assistant/proposals/${proposalId}/decision`,
        { method: 'POST', body: { decision } },
      );
      setItems((prev) =>
        prev.map((item) => ({
          ...item,
          proposals: item.proposals?.map((p) =>
            p.id === proposalId ? result.proposal : p,
          ),
        })),
      );
      showToast(decision === 'confirm' ? '已执行，数据已更新' : '已拒绝提案', 'success');
      await queryClient.invalidateQueries();
    } catch (err) {
      showToast(errorMessage(err), 'danger');
    } finally {
      setDeciding(null);
    }
  }

  function startListening() {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Recognition) {
      setError('当前浏览器不支持语音识别，请用文字输入。');
      return;
    }
    try {
      const recognition = new Recognition();
      recognition.lang = 'zh-CN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      recognition.continuous = false;
      recognition.onstart = () => {
        setListening(true);
        setError(null);
      };
      recognition.onresult = (event) => {
        const text = event.results[0]?.[0]?.transcript ?? '';
        setListening(false);
        if (text.trim()) void send(text);
      };
      recognition.onerror = (event) => {
        setListening(false);
        setError(
          event.error === 'not-allowed'
            ? '麦克风权限未开启，请允许麦克风或改用文字。'
            : '没有听清，请再说一次或改用文字。',
        );
      };
      recognition.onend = () => setListening(false);
      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setError('语音识别启动失败，请改用文字。');
    }
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void send(input);
    }
  }

  function reset() {
    setItems([]);
    setThreadId(null);
    setError(null);
    inputRef.current?.focus();
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="关闭助手"
        onClick={close}
        className="absolute inset-0 bg-black/30 animate-fade"
      />
      <aside className="animate-slide-up relative flex h-full w-full max-w-[480px] flex-col bg-white shadow-2xl">
        <header className="flex items-center gap-2 border-b border-line px-4 py-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-[11px] bg-gradient-to-br from-[#FF9A6C] to-brand text-white shadow-sm">
            <Sparkles size={17} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-bold text-ink">掌柜 AI</div>
            <div className="text-[10.5px] text-ink-3">基于你的真实门店数据 · 会先查再答</div>
          </div>
          <button
            type="button"
            onClick={reset}
            aria-label="新对话"
            className="press flex h-9 w-9 items-center justify-center rounded-full text-ink-3 hover:bg-[#F5F4F0]"
          >
            <Plus size={17} />
          </button>
          <button
            type="button"
            onClick={close}
            aria-label="关闭助手"
            className="press flex h-9 w-9 items-center justify-center rounded-full bg-[#F5F4F0] text-ink-3"
          >
            <X size={17} />
          </button>
        </header>

        <div ref={scrollRef} className="hide-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-4">
          {items.length === 0 && !loading ? (
            <div className="flex flex-col items-center px-2 pb-4 pt-8 text-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-full bg-brand-soft text-brand-deep">
                <Sparkles size={26} />
              </span>
              <h2 className="mt-3 text-[17px] font-bold text-ink">老板，今天想让我干什么？</h2>
              <p className="mt-1 max-w-[300px] text-[12px] leading-5 text-ink-3">
                我会先查门店的真实数据，再回答。涉及付款、排班、采购的动作，会先给你确认。
              </p>
              <div className="mt-5 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
                {suggestions.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => void send(s.prompt)}
                    className="press rounded-[12px] border border-line bg-[#FBFAF8] px-3 py-2.5 text-left text-[12.5px] font-semibold text-ink hover:border-brand/40"
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="space-y-3">
            {items.map((item) =>
              item.role === 'user' ? (
                <div key={item.id} className="flex justify-end">
                  <div className="max-w-[85%] whitespace-pre-wrap rounded-[14px] rounded-br-[4px] bg-brand px-3.5 py-2.5 text-[13px] leading-5 text-white">
                    {item.content}
                  </div>
                </div>
              ) : (
                <div key={item.id} className="flex items-start gap-2">
                  <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-deep">
                    <Sparkles size={14} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="whitespace-pre-wrap rounded-[14px] rounded-tl-[4px] border border-line bg-[#FBFAF8] px-3.5 py-2.5 text-[13px] leading-[21px] text-ink">
                      {item.content}
                    </div>
                    {item.proposals && item.proposals.length > 0 ? (
                      <div className="mt-2 space-y-2">
                        {item.proposals.map((proposal) => (
                          <div
                            key={proposal.id}
                            className="rounded-[12px] border border-brand/20 bg-brand-soft p-3"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="text-[12.5px] font-semibold text-ink">
                                {proposal.summary}
                              </div>
                              <Pill
                                tone={
                                  proposal.status === 'executed'
                                    ? 'success'
                                    : proposal.status === 'rejected'
                                      ? 'danger'
                                      : 'warn'
                                }
                              >
                                {proposal.status === 'executed'
                                  ? '已执行'
                                  : proposal.status === 'rejected'
                                    ? '已拒绝'
                                    : '待确认'}
                              </Pill>
                            </div>
                            {proposal.status === 'proposed' ? (
                              <div className="mt-2.5 flex gap-2">
                                <Button
                                  size="sm"
                                  loading={deciding === proposal.id}
                                  onClick={() => void decide(proposal.id, 'confirm')}
                                >
                                  <Check size={14} /> 确认执行
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  disabled={deciding === proposal.id}
                                  onClick={() => void decide(proposal.id, 'reject')}
                                >
                                  拒绝
                                </Button>
                              </div>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              ),
            )}
            {loading ? (
              <div className="flex items-center gap-2 text-[12px] text-ink-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-brand-soft">
                  <Loader2 size={14} className="animate-spin text-brand" />
                </span>
                掌柜正在查数据…
              </div>
            ) : null}
          </div>
        </div>

        <div className="border-t border-line px-4 py-3">
          {error ? (
            <div className="mb-2 rounded-[10px] bg-[#FDECEC] px-3 py-2 text-[11.5px] leading-4 text-danger">
              {error}
            </div>
          ) : null}
          <div className="flex items-end gap-2">
            <button
              type="button"
              onClick={startListening}
              aria-label={listening ? '停止语音输入' : '语音输入'}
              className={cls(
                'press flex h-11 w-11 shrink-0 items-center justify-center rounded-full',
                listening ? 'animate-ripple bg-danger text-white' : 'bg-[#F5F4F0] text-ink-3',
              )}
            >
              {listening ? <Square size={16} /> : <Mic size={18} />}
            </button>
            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={onKeyDown}
              rows={1}
              maxLength={4000}
              aria-label="给掌柜发消息"
              placeholder="问一句，比如：今天收的钱对得上吗？"
              className="max-h-32 min-h-11 w-full flex-1 resize-none rounded-[12px] border border-line bg-[#FBFAF8] px-3 py-3 text-[13px] leading-5 text-ink outline-none focus:border-brand"
            />
            <button
              type="button"
              onClick={() => void send(input)}
              disabled={!input.trim() || loading}
              aria-label="发送"
              className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand text-white disabled:opacity-40"
            >
              <Send size={17} />
            </button>
          </div>
          <p className="mt-1.5 text-[10px] text-ink-3">
            数字来自你的门店数据；涉及钱和排班的操作都会先确认。
          </p>
        </div>
      </aside>
    </div>
  );
}
