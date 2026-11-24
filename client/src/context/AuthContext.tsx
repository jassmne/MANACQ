import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { apiRequest, getToken, setToken } from '../lib/api';
import { SchoolWidePolicy, User } from '../types';

interface AssignedLabBrief {
  id: number;
  name: string;
  code: string;
  building: string;
  room: string;
  lab_type: string;
  member_role: 'primary' | 'co_in_charge';
}

interface AuthContextValue {
  user: User | null;
  assignedLabs: AssignedLabBrief[];
  policy: SchoolWidePolicy | null;
  loading: boolean;
  sessionWarning: boolean;
  refreshUser: () => Promise<void>;
  loginWithToken: (token: string, user: User) => Promise<void>;
  logout: (reason?: string) => void;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes session timeout
const WARN_BEFORE_MS = 2 * 60 * 1000; // warn 2 minutes before timeout

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [assignedLabs, setAssignedLabs] = useState<AssignedLabBrief[]>([]);
  const [policy, setPolicy] = useState<SchoolWidePolicy | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionWarning, setSessionWarning] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const idleTimerRef = useRef<number | null>(null);
  const warnTimerRef = useRef<number | null>(null);

  const logout = useCallback((reason?: string) => {
    setToken(null);
    setUser(null);
    setAssignedLabs([]);
    setSessionWarning(false);
    if (reason) setSessionNotice(reason);
  }, []);

  const refreshUser = useCallback(async () => {
    const token = getToken();
    if (!token) {
      setUser(null);
      setAssignedLabs([]);
      setLoading(false);
      return;
    }
    try {
      const data = await apiRequest('/api/auth/me');
      setUser(data.user);
      setAssignedLabs(data.assigned_labs || []);
      setPolicy(data.warning_policy || null);
    } catch {
      setToken(null);
      setUser(null);
      setAssignedLabs([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const loginWithToken = useCallback(
    async (token: string, nextUser: User) => {
      setToken(token);
      setUser(nextUser);
      setSessionNotice(null);
      await refreshUser();
    },
    [refreshUser]
  );

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    const onExpired = () => logout('Your session has expired. Please log in again.');
    window.addEventListener('chmsu:session-expired', onExpired);
    return () => window.removeEventListener('chmsu:session-expired', onExpired);
  }, [logout]);

  // Idle session timeout tracker
  useEffect(() => {
    if (!user) return;

    const resetTimers = () => {
      setSessionWarning(false);
      if (warnTimerRef.current) window.clearTimeout(warnTimerRef.current);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);

      warnTimerRef.current = window.setTimeout(() => {
        setSessionWarning(true);
      }, IDLE_TIMEOUT_MS - WARN_BEFORE_MS);

      idleTimerRef.current = window.setTimeout(() => {
        logout('Signed out automatically after 30 minutes of inactivity.');
      }, IDLE_TIMEOUT_MS);
    };

    const events = ['mousemove', 'keydown', 'click', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, resetTimers, { passive: true }));
    resetTimers();

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, resetTimers));
      if (warnTimerRef.current) window.clearTimeout(warnTimerRef.current);
      if (idleTimerRef.current) window.clearTimeout(idleTimerRef.current);
    };
  }, [user, logout]);

  return (
    <AuthContext.Provider
      value={{
        user,
        assignedLabs,
        policy,
        loading,
        sessionWarning,
        refreshUser,
        loginWithToken,
        logout,
        sessionNotice,
        clearSessionNotice: () => setSessionNotice(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
