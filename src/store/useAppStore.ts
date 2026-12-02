import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { runFlow } from '../ai/engine';
import { demoCommands } from '../data/mock';
import { clamp, sleep, uid } from '../lib/format';
import type {
  AiMessage,
  FlowAction,
  FlowResult,
  HistoryEntry,
  PendingAction,
  Role,
} from '../types';

type Subscription = 'trial' | 'pro';

interface DemoState {
  running: boolean;
  index: number;
}

interface AppState {
  storeId: string;
  role: Role;
  subscription: Subscription;

  micOpen: boolean;
  messages: AiMessage[];
  currentResult: FlowResult | null;
  running: boolean;
  thinking: string;
  toast: string | null;
  pendingAction: PendingAction | null;

  history: HistoryEntry[];
  confirmedActions: string[];
  paidOrderIds: string[];
  swapApproved: boolean;
  tasksDone: string[];
  procurementStep: number;
  demo: DemoState;

  setStore: (id: string) => void;
  setRole: (role: Role) => void;
  setSubscription: (s: Subscription) => void;
  openMic: () => void;
  closeMic: () => void;
  setToast: (message: string) => void;
  clearToast: () => void;

  executeCommand: (command: string) => Promise<void>;
  requestConfirm: (action: FlowAction, flowTitle: string) => void;
  cancelConfirm: () => void;
  confirmAction: () => void;

  startDemo: () => Promise<void>;
  stopDemo: () => void;

  setProcurementStep: (step: number) => void;
  toggleTask: (taskId: string) => void;
  resetDemoData: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      storeId: 'all',
      role: 'boss',
      subscription: 'pro',

      micOpen: false,
      messages: [],
      currentResult: null,
      running: false,
      thinking: '',
      toast: null,
      pendingAction: null,

      history: [],
      confirmedActions: [],
      paidOrderIds: [],
      swapApproved: false,
      tasksDone: [],
      procurementStep: 1,
      demo: { running: false, index: 0 },

      setStore: (id) => set({ storeId: id }),
      setRole: (role) => set({ role }),
      setSubscription: (subscription) => set({ subscription }),

      openMic: () => set({ micOpen: true }),
      closeMic: () =>
        set({
          micOpen: false,
          pendingAction: null,
          demo: { running: false, index: 0 },
        }),
      setToast: (message) => set({ toast: message }),
      clearToast: () => set({ toast: null }),

      executeCommand: async (command) => {
        const text = command.trim();
        if (!text || get().running) return;

        const userMessage: AiMessage = {
          id: uid('u'),
          role: 'user',
          text,
          at: Date.now(),
        };

        set((s) => ({
          running: true,
          thinking: '掌柜正在处理…',
          currentResult: null,
          messages: [...s.messages, userMessage].slice(-24),
        }));

        try {
          const result = await runFlow(text, get().storeId, (thinking) => {
            set({ thinking });
          });

          const assistantMessage: AiMessage = {
            id: uid('a'),
            role: 'assistant',
            text: result.speech,
            at: Date.now(),
            result,
          };

          const entry: HistoryEntry = {
            id: uid('h'),
            at: Date.now(),
            command: text,
            title: result.title,
          };

          set((s) => ({
            running: false,
            thinking: '',
            currentResult: result,
            messages: [...s.messages, assistantMessage].slice(-24),
            history: [entry, ...s.history].slice(0, 40),
          }));
        } catch {
          set({
            running: false,
            thinking: '',
            toast: '掌柜刚才走神了，麻烦再试一次',
          });
        }
      },

      requestConfirm: (action, flowTitle) => set({ pendingAction: { action, flowTitle } }),
      cancelConfirm: () => set({ pendingAction: null }),

      confirmAction: () => {
        const pending = get().pendingAction;
        if (!pending) return;
        const { action, flowTitle } = pending;
        const effectData = action.effectData ?? {};

        if (action.effect === 'swap-approve') {
          set({ swapApproved: true });
        }
        if (action.effect === 'payment') {
          const ids = (effectData.orderIds as string[] | undefined) ?? [];
          set((s) => ({ paidOrderIds: [...new Set([...s.paidOrderIds, ...ids])] }));
        }

        const entry: HistoryEntry = {
          id: uid('h'),
          at: Date.now(),
          command: flowTitle,
          title: action.label,
          effect: action.effect,
        };

        set((s) => ({
          confirmedActions: [...new Set([...s.confirmedActions, action.id])],
          pendingAction: null,
          history: [entry, ...s.history].slice(0, 40),
          toast: action.toast ?? '已执行 ✅',
        }));
      },

      startDemo: async () => {
        if (get().demo.running) return;
        set({ demo: { running: true, index: 0 }, micOpen: true });

        for (let i = 0; i < demoCommands.length; i += 1) {
          if (!get().demo.running) break;
          set({ demo: { running: true, index: i } });
          await get().executeCommand(demoCommands[i]);
          await sleep(1500);
        }

        if (get().demo.running) {
          set({ demo: { running: false, index: demoCommands.length }, toast: '5 大痛点演示完成 ✅' });
        }
      },

      stopDemo: () => set({ demo: { running: false, index: 0 } }),

      setProcurementStep: (step) => set({ procurementStep: clamp(step, 1, 4) }),
      toggleTask: (taskId) =>
        set((s) => ({
          tasksDone: s.tasksDone.includes(taskId)
            ? s.tasksDone.filter((id) => id !== taskId)
            : [...s.tasksDone, taskId],
        })),

      resetDemoData: () =>
        set({
          history: [],
          confirmedActions: [],
          paidOrderIds: [],
          swapApproved: false,
          tasksDone: [],
          procurementStep: 1,
          messages: [],
          currentResult: null,
          toast: '演示数据已重置',
        }),
    }),
    {
      name: 'boss-ai-demo-v1',
      partialize: (s) => ({
        storeId: s.storeId,
        role: s.role,
        subscription: s.subscription,
        history: s.history,
        confirmedActions: s.confirmedActions,
        paidOrderIds: s.paidOrderIds,
        swapApproved: s.swapApproved,
        tasksDone: s.tasksDone,
        procurementStep: s.procurementStep,
      }),
    },
  ),
);
