import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { SessionResponse } from '@bossai/shared';
import { api } from '../lib/api';
import { useAppStore } from '../store/appStore';

export const sessionKey = ['session'] as const;

export interface SessionEnvelope {
  session: SessionResponse | null;
}

export function useSessionQuery() {
  const hydrateSession = useAppStore((s) => s.hydrateSession);
  const query = useQuery({
    queryKey: sessionKey,
    queryFn: () => api<SessionEnvelope>('/auth/session'),
    staleTime: 60_000,
    retry: false,
  });

  useEffect(() => {
    if (query.data?.session) hydrateSession(query.data.session);
  }, [query.data, hydrateSession]);

  return query;
}

export function useSession(): SessionResponse | null {
  const query = useSessionQuery();
  return query.data?.session ?? null;
}

interface AuthEnvelope {
  session: SessionResponse;
  emailDelivered?: boolean;
}

export function useLogin() {
  const queryClient = useQueryClient();
  const hydrateSession = useAppStore((s) => s.hydrateSession);
  return useMutation({
    mutationFn: (input: { email: string; password: string }) =>
      api<AuthEnvelope>('/auth/login', { method: 'POST', body: input }),
    onSuccess: (data) => {
      queryClient.setQueryData<SessionEnvelope>(sessionKey, { session: data.session });
      hydrateSession(data.session);
    },
  });
}

export function useRegister() {
  const queryClient = useQueryClient();
  const hydrateSession = useAppStore((s) => s.hydrateSession);
  return useMutation({
    mutationFn: (input: {
      email: string;
      password: string;
      name: string;
      organizationName: string;
      storeName: string;
      timezone?: string;
    }) => api<AuthEnvelope>('/auth/register', { method: 'POST', body: input }),
    onSuccess: (data) => {
      queryClient.setQueryData<SessionEnvelope>(sessionKey, { session: data.session });
      hydrateSession(data.session);
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<{ ok: true }>('/auth/logout', { method: 'POST' }),
    onSettled: () => {
      queryClient.setQueryData<SessionEnvelope>(sessionKey, { session: null });
      queryClient.clear();
      useAppStore.setState({ activeOrgId: null, activeStoreId: null, assistantOpen: false });
    },
  });
}

export function useAcceptInvite() {
  const queryClient = useQueryClient();
  const hydrateSession = useAppStore((s) => s.hydrateSession);
  return useMutation({
    mutationFn: (input: { token: string; name: string; password: string }) =>
      api<AuthEnvelope>('/auth/accept-invite', { method: 'POST', body: input }),
    onSuccess: (data) => {
      queryClient.setQueryData<SessionEnvelope>(sessionKey, { session: data.session });
      hydrateSession(data.session);
    },
  });
}
