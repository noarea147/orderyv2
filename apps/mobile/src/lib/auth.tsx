import type { Me } from '@ordery/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type Href, router } from 'expo-router';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import { configureApiClient } from '@/api/client';
import { endpoints } from '@/api/endpoints';

import { currentLocale } from './i18n';
import { registerForPush, unregisterPush } from './push';
import { STORAGE_KEYS, secure } from './storage';

interface AuthValue {
  ready: boolean;
  token: string | null;
  me: Me | null;
  isSignedIn: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signInGoogle: (idToken: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<void>;
  sendOtp: (phone: string) => Promise<void>;
  verifyOtp: (phone: string, code: string) => Promise<void>;
  signOut: () => Promise<void>;
  /** Clears local credentials after the account was deleted server-side. */
  forget: () => Promise<void>;
  /** Returns true when signed in, else opens the login screen (and comes back afterwards). */
  requireAuth: (returnTo?: string) => boolean;
}

const Ctx = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const tokenRef = useRef<string | null>(null);

  const applyToken = useCallback(
    async (next: string | null) => {
      tokenRef.current = next;
      setToken(next);
      await secure.set(STORAGE_KEYS.token, next);
      // Viewer-specific data (favorites, viewer flags, orders…) must be refetched.
      await queryClient.invalidateQueries();
    },
    [queryClient],
  );

  useEffect(() => {
    configureApiClient({
      getToken: () => tokenRef.current,
      getLocale: () => currentLocale(),
      onUnauthorized: () => {
        tokenRef.current = null;
        setToken(null);
        void secure.set(STORAGE_KEYS.token, null);
        queryClient.removeQueries({ queryKey: ['me'] });
      },
    });
    void secure
      .get(STORAGE_KEYS.token)
      .then((stored) => {
        tokenRef.current = stored;
        setToken(stored);
      })
      .finally(() => setReady(true));
  }, [queryClient]);

  const meQuery = useQuery({
    queryKey: ['me', token],
    queryFn: endpoints.me,
    enabled: ready && !!token,
    staleTime: 60_000,
  });

  // Register this device for push once signed in.
  useEffect(() => {
    if (meQuery.data) void registerForPush();
  }, [meQuery.data]);

  const finish = useCallback(
    async (next: string | null) => {
      if (!next) throw new Error('No session token returned');
      await applyToken(next);
    },
    [applyToken],
  );

  const value = useMemo<AuthValue>(
    () => ({
      ready,
      token,
      me: token ? (meQuery.data ?? null) : null,
      isSignedIn: !!token,
      signIn: async (email, password) => {
        const { token: t } = await endpoints.signIn(email.trim(), password);
        await finish(t);
      },
      signInGoogle: async (idToken) => {
        const { token: t } = await endpoints.signInGoogle(idToken);
        await finish(t);
      },
      signUp: async (name, email, password) => {
        const { token: t } = await endpoints.signUp(name.trim(), email.trim(), password, currentLocale());
        await finish(t);
      },
      sendOtp: async (phone) => {
        await endpoints.sendOtp(phone);
      },
      verifyOtp: async (phone, code) => {
        const { token: t } = await endpoints.verifyOtp(phone, code.trim());
        await finish(t);
      },
      signOut: async () => {
        await unregisterPush().catch(() => undefined);
        await endpoints.signOut().catch(() => undefined);
        await applyToken(null);
        queryClient.removeQueries({ queryKey: ['me'] });
      },
      forget: async () => {
        await applyToken(null);
        queryClient.clear();
      },
      requireAuth: (returnTo) => {
        if (tokenRef.current) return true;
        router.push({ pathname: '/login', params: returnTo ? { next: returnTo } : {} } as Href);
        return false;
      },
    }),
    [ready, token, meQuery.data, finish, applyToken, queryClient],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
