import { useEffect, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardCheck,
  Mic,
  Pause,
  Play,
  Send,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { PageHeader } from '../../components/PageHeader';
import { Btn, IconBadge, Pill, SectionTitle } from '../../components/ui';
import { chatsFor } from '../../data/mock';
import { useAppStore } from '../../store/useAppStore';
import type { ChatMessage, FlowAction } from '../../types';

const ME = '陈晓';

const AVATAR_TONES = [
  'bg-[#FFF1EA] text-[#E85D2A]',
  'bg-[#E8F6EF] text-[#2E9E6B]',
  'bg-[#EEF2FF] text-[#4F46E5]',
  'bg-[#FEF4E4] text-[#B97708]',
  'bg-[#FDECEC] text-[#E5484D]',
  'bg-[#F1F0EC] text-[#6B7280]',
];

/** 同一个名字永远拿到同一种头像色。 */
function avatarTone(name: string): string {
  let hash = 7;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) % 997;
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

const WAVE_HEIGHTS = [8, 14, 20, 12, 22, 16, 10, 18, 13, 21, 15, 9, 19, 11, 17, 14, 9, 12];

export function StaffChat() {
  const openMic = useAppStore((s) => s.openMic);
  const executeCommand = useAppStore((s) => s.executeCommand);
  const requestConfirm = useAppStore((s) => s.requestConfirm);
  const setToast = useAppStore((s) => s.setToast);
  const confirmedActions = useAppStore((s) => s.confirmedActions);

  const [messages, setMessages] = useState<ChatMessage[]>(() =>
    [...chatsFor('central')].sort((a, b) => a.at.localeCompare(b.at)),
  );
  const [draft, setDraft] = useState('');
  const [voicePlaying, setVoicePlaying] = useState(false);
  const [checkedTodos, setCheckedTodos] = useState<string[]>([]);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const mounted = useRef(false);

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  useEffect(() => {
    if (!voicePlaying) return;
    const timer = window.setTimeout(() => setVoicePlaying(false), 7000);
    return () => window.clearTimeout(timer);
  }, [voicePlaying]);

  const ask = (command: string) => {
    openMic();
    void executeCommand(command);
  };

  const todoMessages = messages.filter(
    (m): m is ChatMessage & { todo: string } => Boolean(m.todo) && m.from !== ME,
  );
  const todoDone = confirmedActions.includes('staff-todo');

  const send = () => {
    const text = draft.trim();
    if (!text) return;
    const at = new Date().toLocaleTimeString('zh-CN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    setMessages((prev) => [
      ...prev,
      { id: `local-${Date.now()}`, storeId: 'central', from: ME, text, at },
    ]);
    setDraft('');
    setToast('消息已发送（演示 mock）');
  };

  const toggleTodo = (id: string) => {
    setCheckedTodos((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const createTodos = () => {
    const action: FlowAction = {
      id: 'staff-todo',
      label: '生成待办并 @店长',
      kind: 'confirm',
      effect: 'generic',
      confirmTitle: '确认生成待办并 @店长？',
      confirmLines: todoMessages.slice(0, 3).map((m) => `${m.todo} · @${m.from}`),
      toast: '待办已生成，已 @王梅',
    };
    requestConfirm(action, '团队沟通 · 待办提取');
  };

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        title="团队沟通"
        subtitle="市中心店 · 5 位同事"
        eyebrow="TEAM CHAT"
        showStore={false}
        right={<Pill tone="info">4 条未读</Pill>}
      />

      <div className="flex-1 space-y-3 px-5 pb-3">
        <div className="rounded-card border border-brand/15 bg-gradient-to-br from-brand-soft to-[#FFF9F4] p-3.5 shadow-sm">
          <div className="flex items-start gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] bg-white text-brand-deep shadow-sm">
              <Sparkles size={17} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-bold leading-[18px] text-ink">
                AI 帮你读了 5 条消息，提取 4 个待办
              </div>
              <p className="mt-0.5 text-[11px] leading-[16px] text-ink-3">
                冰箱温度、周末临期、新兼职培训都记下了，下面可以直接生成待办。
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => ask('群里有什么没看的')}
            className="press mt-2.5 flex h-11 w-full items-center justify-center gap-1.5 rounded-[12px] bg-brand text-[12.5px] font-bold text-white shadow-float"
          >
            <Sparkles size={14} />
            让掌柜总结
          </button>
        </div>

        <section>
          <SectionTitle
            title="群聊消息"
            hint="按时间顺序 · 支持文字和语音"
            action={
              <span className="num text-[11px] font-semibold text-ink-3">
                {messages.length} 条
              </span>
            }
          />
          <div className="rounded-card bg-white p-3.5 shadow-card">
            <div className="mb-3 flex items-center justify-center">
              <span className="rounded-pill bg-[#F5F4F0] px-2 py-0.5 text-[9.5px] text-ink-3">
                今天 · 12月2日
              </span>
            </div>
            <div className="space-y-3.5">
              {messages.map((msg) => {
                const mine = msg.from === ME;

                if (mine) {
                  return (
                    <div key={msg.id} className="flex flex-col items-end">
                      <div className="mb-1 flex items-center gap-1.5">
                        <span className="text-[11px] font-bold text-brand-deep">{ME}</span>
                        <span className="num text-[9.5px] text-ink-3">{msg.at}</span>
                      </div>
                      <div className="inline-block max-w-[82%] rounded-[14px] rounded-tr-[5px] bg-brand px-3 py-2 text-[13px] leading-[19px] text-white shadow-sm">
                        {msg.text}
                      </div>
                    </div>
                  );
                }

                const isVoice = msg.from === 'Kevin' && msg.text.includes('冰箱温度');

                return (
                  <div key={msg.id} className="flex items-start gap-2">
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[12px] font-bold ${avatarTone(
                        msg.from,
                      )}`}
                    >
                      {msg.from.slice(0, 1)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex items-center gap-1.5">
                        <span className="text-[11px] font-bold text-ink">{msg.from}</span>
                        <span className="num text-[9.5px] text-ink-3">{msg.at}</span>
                      </div>
                      {isVoice ? (
                        <button
                          type="button"
                          aria-label={voicePlaying ? '暂停语音' : '播放语音'}
                          aria-pressed={voicePlaying}
                          onClick={() => {
                            setVoicePlaying((prev) => !prev);
                            setToast('语音播放为演示 mock');
                          }}
                          className={`press w-full max-w-[286px] rounded-[14px] rounded-tl-[5px] border px-3 py-2 text-left shadow-sm ${
                            voicePlaying
                              ? 'border-brand/35 bg-brand-soft/60'
                              : 'border-line/70 bg-[#F5F4F0]'
                          }`}
                        >
                          <span className="flex items-center gap-2.5">
                            <span
                              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white shadow-sm ${
                                voicePlaying ? 'text-brand-deep' : 'text-ink-3'
                              }`}
                            >
                              {voicePlaying ? (
                                <Pause size={14} fill="currentColor" />
                              ) : (
                                <Play size={14} fill="currentColor" className="ml-0.5" />
                              )}
                            </span>
                            <span className="flex h-6 flex-1 items-center justify-between">
                              {WAVE_HEIGHTS.map((height, index) => (
                                <span
                                  key={index}
                                  className={`w-[3px] rounded-full ${
                                    voicePlaying ? 'wave-bar bg-brand' : 'bg-[#BEBAB2]'
                                  }`}
                                  style={{
                                    height,
                                    animationDelay: voicePlaying ? `${index * 70}ms` : undefined,
                                  }}
                                />
                              ))}
                            </span>
                            <span className="num shrink-0 text-[10.5px] font-semibold text-ink-3">
                              0:07
                            </span>
                          </span>
                          <span className="mt-1.5 block border-t border-line/70 pt-1.5 text-[10.5px] leading-[15px] text-ink-3">
                            转文字：{msg.text}
                          </span>
                        </button>
                      ) : (
                        <div className="inline-block max-w-full rounded-[14px] rounded-tl-[5px] bg-[#F5F4F0] px-3 py-2 text-[13px] leading-[19px] text-ink">
                          {msg.text}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={bottomRef} className="h-px scroll-mb-24" aria-hidden="true" />
            </div>
          </div>
        </section>

        <section>
          <SectionTitle
            title="AI 提取的待办"
            hint="勾选后一次性生成清单"
            action={<Pill tone="warn">{todoMessages.length} 条</Pill>}
          />
          <div className="rounded-card bg-white p-3.5 shadow-card">
            <div className="flex items-center gap-2.5">
              <IconBadge tone="info">
                <ClipboardCheck size={17} />
              </IconBadge>
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-bold text-ink">
                  今天要跟进的 {todoMessages.length} 件事
                </div>
                <div className="text-[10.5px] text-ink-3">来自群聊 · AI 已按时间排好</div>
              </div>
            </div>

            <div className="mt-2 divide-y divide-line/70">
              {todoMessages.map((msg) => {
                const checked = checkedTodos.includes(msg.id);
                return (
                  <button
                    key={msg.id}
                    type="button"
                    aria-pressed={checked}
                    onClick={() => toggleTodo(msg.id)}
                    className="press flex min-h-[44px] w-full items-start gap-2.5 py-2 text-left"
                  >
                    <span
                      className={`mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border ${
                        checked
                          ? 'border-success bg-success text-white'
                          : 'border-[#D8D5CE] bg-white text-transparent'
                      }`}
                    >
                      {checked ? <Check size={12} strokeWidth={3} /> : null}
                    </span>
                    <span
                      className={`min-w-0 flex-1 text-[12px] leading-[17px] ${
                        checked ? 'text-ink-3 line-through' : 'text-ink'
                      }`}
                    >
                      {msg.todo}
                    </span>
                    <span className="shrink-0 rounded-pill bg-brand-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand-deep">
                      @{msg.from}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-3">
              {todoDone ? (
                <div className="flex h-12 w-full items-center justify-center gap-1.5 rounded-[14px] border border-success/30 bg-[#E8F6EF] text-[14px] font-semibold text-success">
                  <CheckCircle2 size={17} />
                  待办已生成 · 已 @王梅
                </div>
              ) : (
                <Btn size="lg" onClick={createTodos}>
                  <ClipboardCheck size={16} />
                  生成待办并 @店长
                </Btn>
              )}
            </div>

            <p className="mt-2.5 flex items-start gap-1.5 text-[10px] leading-4 text-ink-3">
              <ShieldCheck size={12} className="mt-[1px] shrink-0" />
              排班争议请走正式换班流程，AI 会引导 @店长
            </p>
          </div>
        </section>
      </div>

      {/* sticky 输入区：盖住全局麦克风，聊天页用自己的麦克风入口 */}
      <div className="sticky bottom-0 z-40 border-t border-line bg-white px-5 pb-5 pt-3 shadow-[0_-4px_18px_rgba(31,35,40,.06)]">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
          className="flex items-center gap-2"
        >
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            aria-label="输入群聊消息"
            placeholder="发消息给市中心店群…"
            className="h-11 min-w-0 flex-1 rounded-[13px] bg-[#F5F4F0] px-3.5 text-[13px] text-ink outline-none placeholder:text-ink-3/70 focus:ring-2 focus:ring-brand/30"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            aria-label="发送消息"
            className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] bg-brand text-white shadow-float disabled:opacity-40"
          >
            <Send size={18} />
          </button>
          <button
            type="button"
            onClick={openMic}
            aria-label="语音输入"
            className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-[13px] bg-brand-soft text-brand-deep"
          >
            <Mic size={18} />
          </button>
        </form>
      </div>
    </div>
  );
}
