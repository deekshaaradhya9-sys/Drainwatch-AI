import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { UserProfile, UserRole } from '../types/drainwatch';

interface AuthContextValue {
  user: UserProfile | null;
  token: string | null;
  loading: boolean;
  wsConnected: boolean;
  lastRealtimeEvent: { event: string; payload: Record<string, unknown>; timestamp: string } | null;
  apiFetch: <T = unknown>(url: string, init?: RequestInit) => Promise<T>;
  login: (email: string, password: string) => Promise<UserProfile>;
  register: (data: {
    full_name: string;
    email: string;
    phone?: string;
    area?: string;
    password: string;
  }) => Promise<UserProfile>;
  demoLogin: (role: UserRole) => Promise<UserProfile>;
  bootstrapAdmin: (data: {
    full_name: string;
    email: string;
    password: string;
    passcode?: string;
  }) => Promise<UserProfile>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  // JWT kept strictly in React memory (never localStorage/sessionStorage);
  // HttpOnly partitioned cookie provides transparent reload persistence.
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [lastRealtimeEvent, setLastRealtimeEvent] = useState<{
    event: string;
    payload: Record<string, unknown>;
    timestamp: string;
  } | null>(null);

  const wsRef = useRef<WebSocket | null>(null);

  const apiFetch = useCallback(
    async <T = unknown>(url: string, init: RequestInit = {}): Promise<T> => {
      const headers = new Headers(init.headers);
      headers.set('X-Requested-With', 'DrainWatchAI');
      if (token && !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      if (!(init.body instanceof FormData) && init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }

      const res = await fetch(url, {
        ...init,
        headers,
        credentials: 'same-origin',
      });

      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json') ? await res.json() : await res.text();
      if (!res.ok) {
        const msg =
          typeof data === 'object' && data && 'error' in data
            ? String((data as { error: unknown }).error)
            : `Request failed with status ${res.status}`;
        throw new Error(msg);
      }
      return data as T;
    },
    [token]
  );

  const refreshProfile = useCallback(async () => {
    try {
      const data = await apiFetch<{ user: UserProfile }>('/api/profile');
      setUser(data.user);
    } catch {
      setUser(null);
      setToken(null);
    }
  }, [apiFetch]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch('/api/profile', {
          headers: { 'X-Requested-With': 'DrainWatchAI' },
          credentials: 'same-origin',
        });
        if (res.ok && active) {
          const data = (await res.json()) as { user: UserProfile };
          setUser(data.user);
        }
      } catch {
        // Not signed in yet
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Real-time WebSocket connection with automatic reconnect
  useEffect(() => {
    if (!user) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsConnected(false);
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const qs = token ? `?token=${encodeURIComponent(token)}` : '';
      const socket = new WebSocket(`${proto}//${window.location.host}/ws${qs}`);
      wsRef.current = socket;

      socket.onopen = () => {
        if (!cancelled) setWsConnected(true);
      };

      socket.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as {
            event: string;
            payload?: Record<string, unknown>;
            timestamp: string;
          };
          if (parsed.event && parsed.event !== 'ws:connected') {
            setLastRealtimeEvent({
              event: parsed.event,
              payload: parsed.payload || {},
              timestamp: parsed.timestamp || new Date().toISOString(),
            });
          }
        } catch {
          // ignore malformed frames
        }
      };

      socket.onclose = () => {
        if (!cancelled) {
          setWsConnected(false);
          reconnectTimer = setTimeout(connect, 4000);
        }
      };
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [user, token]);

  const login = async (email: string, password: string): Promise<UserProfile> => {
    const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    setToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const register = async (payload: {
    full_name: string;
    email: string;
    phone?: string;
    area?: string;
    password: string;
  }): Promise<UserProfile> => {
    const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const demoLogin = async (role: UserRole): Promise<UserProfile> => {
    const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/demo-login', {
      method: 'POST',
      body: JSON.stringify({ role }),
    });
    setToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const bootstrapAdmin = async (payload: {
    full_name: string;
    email: string;
    password: string;
    passcode?: string;
  }): Promise<UserProfile> => {
    const data = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    setToken(data.token);
    setUser(data.user);
    return data.user;
  };

  const logout = async (): Promise<void> => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setToken(null);
    setUser(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        loading,
        wsConnected,
        lastRealtimeEvent,
        apiFetch,
        login,
        register,
        demoLogin,
        bootstrapAdmin,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
