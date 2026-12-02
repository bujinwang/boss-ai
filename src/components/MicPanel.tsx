import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CalendarDays,
  ClipboardList,
  Mic,
  PackagePlus,
  ReceiptText,
  Send,
  Square,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { quickCommands, demoCommands } from '../data/mock';
import { useAppStore } from '../store/useAppStore';
import { FlowActions, SpeechBubble, ThinkingBubble, UserBubble } from './AiParts';
import { ResultCards } from './ResultCards';
import { Sheet } from './ui';

const CHIP_ICONS: Record<string, typeof Mic> = {
  CalendarDays,
  PackagePlus,
  ClipboardList,
  Wallet,
  TrendingUp,
  ReceiptText,
};

const DEMO_LABELS = ['排班冲突', '进货浪费', '收银对账', '工资税务', '经营复盘'];
const WAVE_HEIGHTS = [10, 20, 14, 26, 18, 30, 22, 16, 26, 12, 20, 9];

export function MicPanel() {
  const open = useAppStore((s) => s.micOpen);
  const close = useAppStore((s) => s.closeMic);
  const running = useAppStore((s) => s.running);
  const thinking = useAppStore((s) => s.thinking);
  const currentResult = useAppStore((s) => s.currentResult);
  const messages = useAppStore((s) => s.messages);
  const executeCommand = useAppStore((s) => s.executeCommand);
  const demo = useAppStore((s) => s.demo);
  const stopDemo = useAppStore((s) => s.stopDemo);

  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [speechError, setSpeechError] = useState('');
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const lastUser = [...messages].reverse().find((m) => m.role === 'user');

  useEffect(() => {
    if (!open) return;
    // 结果先看「我做了什么」的人话结论，再往下看卡片；思考态同样从顶部开始。
    const timer = window.setTimeout(() => {
      const el = scrollRef.current;
      if (el) el.scrollTo({ top: 0, behavior: 'smooth' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [open, running, currentResult]);

  useEffect(() => {
    if (!open) {
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      setListening(false);
    }
  }, [open]);

  useEffect(
    () => () => {
      recognitionRef.current?.abort();
    },
    [],
  );

  function submit(text: string) {
    const value = text.trim();
    if (!value || running) return;
    setInput('');
    void executeCommand(value);
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    submit(input);
  }

  function startListening() {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
    if (!Recognition) {
      setSpeechError('当前浏览器不支持语音识别，点下面的快捷指令一样快');
      return;
    }
    try {
      const rec = new Recognition();
      rec.lang = 'zh-CN';
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.continuous = false;
      rec.onstart = () => {
        setListening(true);
        setSpeechError('');
      };
      rec.onresult = (event) => {
        const text = event.results[0]?.[0]?.transcript ?? '';
        setListening(false);
        if (text.trim()) submit(text);
      };
      rec.onerror = (event) => {
        setListening(false);
        setSpeechError(
          event.error === 'not-allowed'
            ? '麦克风权限没开，先用快捷指令吧'
            : '没听清，再说一次，或直接点快捷指令',
        );
      };
      rec.onend = () => setListening(false);
      recognitionRef.current = rec;
      rec.start();
    } catch {
      setSpeechError('语音识别启动失败，用快捷指令一样快');
    }
  }

  const showWelcome = !lastUser && !running && !currentResult;

  return (
    <Sheet
      open={open}
      onClose={close}
      title="掌柜在听 👂"
      subtitle="说一句话，活就干完 · 语音 / 文字 / 快捷指令都行"
      className="h-[88%]"
    >
      {demo.running ? (
        <div className="mx-4 mb-1 flex items-center gap-2 rounded-[12px] bg-brand-soft px-3 py-2">
          <span className="h-2 w-2 animate-pulse rounded-full bg-brand" />
          <span className="flex-1 text-[11.5px] font-semibold text-brand-deep">
            一键演示 {Math.min(demo.index + 1, demoCommands.length)}/{demoCommands.length} ·{' '}
            {DEMO_LABELS[demo.index] ?? '完成'}
          </span>
          <button
            type="button"
            onClick={() => {
              stopDemo();
              setSpeechError('演示已停止');
            }}
            className="flex items-center gap-1 rounded-pill bg-white px-2.5 py-1 text-[11px] font-semibold text-ink-3"
          >
            <Square size={10} /> 停止
          </button>
        </div>
      ) : null}

      <div ref={scrollRef} className="hide-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-3">
        {showWelcome ? (
          <div className="flex flex-col items-center px-3 pb-3 pt-5 text-center">
            <div className="relative mb-4 flex h-[86px] w-[86px] items-center justify-center">
              <span className="absolute inset-0 rounded-full bg-brand/10" />
              <span className="absolute inset-2 rounded-full bg-brand/15" />
              <button
                type="button"
                onClick={startListening}
                aria-label="开始语音输入"
                className={`press relative flex h-[62px] w-[62px] items-center justify-center rounded-full text-white shadow-float ${
                  listening ? 'animate-pulse-soft bg-danger' : 'bg-brand'
                }`}
              >
                <Mic size={27} />
              </button>
            </div>
            {listening ? (
              <div className="flex h-8 items-center gap-[3px]">
                {WAVE_HEIGHTS.map((h, i) => (
                  <span
                    key={i}
                    className="wave-bar w-[3px] rounded-full bg-brand"
                    style={{ height: h, animationDelay: `${i * 70}ms` }}
                  />
                ))}
              </div>
            ) : null}
            <h3 className="mt-2 text-[17px] font-bold text-ink">
              {listening ? '正在听…' : '老板，今天想让我干什么？'}
            </h3>
            <p className="mt-1 max-w-[260px] text-[12px] leading-[18px] text-ink-3">
              比如「今天收的钱对得上吗」「明天珍珠备多少」，带口音、中英夹杂都行。
            </p>
          </div>
        ) : (
          <div className="space-y-3 pt-1">
            {lastUser ? <UserBubble text={lastUser.text} /> : null}
            {running ? <ThinkingBubble text={thinking} /> : null}
            {!running && currentResult ? (
              <>
                <SpeechBubble text={currentResult.speech} />
                <ResultCards cards={currentResult.cards} />
                <FlowActions result={currentResult} />
              </>
            ) : null}
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-line bg-white px-4 pb-4 pt-2.5">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[10.5px] font-semibold text-ink-3">快捷指令 · 演示稳定可复现</span>
          <span className="text-[10px] text-ink-3">点击即执行</span>
        </div>
        <div className="mb-2.5 grid grid-cols-3 gap-1.5">
          {quickCommands.map((chip) => {
            const Icon = CHIP_ICONS[chip.icon] ?? Mic;
            return (
              <button
                key={chip.id}
                type="button"
                disabled={running}
                onClick={() => submit(chip.command)}
                className="press flex h-[46px] items-center justify-center gap-1.5 rounded-[12px] border border-line bg-[#FBFAF8] text-[12.5px] font-semibold text-ink disabled:opacity-45"
              >
                <Icon size={15} className="text-brand-deep" />
                {chip.label}
              </button>
            );
          })}
        </div>

        <form onSubmit={onSubmit} className="flex items-center gap-2">
          <button
            type="button"
            onClick={startListening}
            aria-label={listening ? '停止语音输入' : '开始语音输入'}
            className={`press flex h-11 w-11 shrink-0 items-center justify-center rounded-full ${
              listening ? 'animate-pulse-soft bg-danger text-white' : 'bg-brand-soft text-brand-deep'
            }`}
          >
            <Mic size={19} />
          </button>
          <input
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="也可以打字，比如：今天收的钱对得上吗"
            className="h-11 min-w-0 flex-1 rounded-pill border border-line bg-[#F8F7F4] px-3.5 text-[12.5px] text-ink outline-none placeholder:text-ink-3/70 focus:border-brand/60"
          />
          <button
            type="submit"
            disabled={!input.trim() || running}
            aria-label="发送"
            className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink text-white disabled:opacity-30"
          >
            <Send size={17} />
          </button>
        </form>
        {speechError ? (
          <p className="mt-1.5 text-[10.5px] leading-4 text-warn">{speechError}</p>
        ) : (
          <p className="mt-1.5 text-[10px] leading-4 text-ink-3">
            {typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)
              ? '点麦克风说话；识别失败会自动回退到快捷指令。'
              : '当前浏览器不支持语音识别，快捷指令与文字输入完全等价。'}
          </p>
        )}
      </div>
    </Sheet>
  );
}
