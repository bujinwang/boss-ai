import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Membership, SessionResponse } from '@bossai/shared';

interface ToastState {
  id: number;
  message: string;
  tone: 'default' | 'success' | 'danger';
}

interface AppState {
  activeOrgId: string | null;
  activeStoreId: string | null;
  assistantOpen: boolean;
  toast: ToastState | null;
  setActiveOrg: (id: string | null) => void;
  setActiveStore: (id: string | null) => void;
  hydrateSession: (session: SessionResponse) => void;
  openAssistant: () => void;
  closeAssistant: () => void;
  toggleAssistant: () => void;
  showToast: (message: string, tone?: ToastState['tone']) => void;
  clearToast: () => void;
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      activeOrgId: null,
      activeStoreId: null,
      assistantOpen: false,
      toast: null,
      setActiveOrg: (id) => set({ activeOrgId: id, activeStoreId: null }),
      setActiveStore: (id) => set({ activeStoreId: id }),
      hydrateSession: (session) => {
        const current = get();
        const membership =
          session.memberships.find((m) => m.organizationId === current.activeOrgId) ??
          session.memberships.find((m) => m.organizationId === session.activeOrganizationId) ??
          session.memberships[0];
        if (!membership) {
          set({ activeOrgId: null, activeStoreId: null });
          return;
        }
        const storeStillValid = membership.stores.some((s) => s.id === current.activeStoreId);
        set({
          activeOrgId: membership.organizationId,
          activeStoreId: storeStillValid
            ? current.activeStoreId
            : (membership.storeId ?? membership.stores[0]?.id ?? null),
        });
      },
      openAssistant: () => set({ assistantOpen: true }),
      closeAssistant: () => set({ assistantOpen: false }),
      toggleAssistant: () => set((s) => ({ assistantOpen: !s.assistantOpen })),
      showToast: (message, tone = 'default') =>
        set({ toast: { id: Date.now(), message, tone } }),
      clearToast: () => set({ toast: null }),
    }),
    {
      name: 'bossai-app',
      partialize: (s) => ({ activeOrgId: s.activeOrgId, activeStoreId: s.activeStoreId }),
    },
  ),
);

export function activeMembership(
  session: SessionResponse | null,
  activeOrgId: string | null,
): Membership | null {
  if (!session) return null;
  return (
    session.memberships.find((m) => m.organizationId === activeOrgId) ??
    session.memberships[0] ??
    null
  );
}

export function useActiveMembership(session: SessionResponse | null): Membership | null {
  const activeOrgId = useAppStore((s) => s.activeOrgId);
  return activeMembership(session, activeOrgId);
}
