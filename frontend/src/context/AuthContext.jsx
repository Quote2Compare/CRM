import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import api from '../services/api.js';

const AuthContext = createContext(null);

/*
 * Session strategy:
 *  - accessToken  (15 min)   → localStorage
 *  - refreshToken (7 days)   → httpOnly cookie (set by backend)
 *  - user object             → localStorage (for instant UI render)
 *
 * On every app load:
 *  1. Render immediately from localStorage (no flash)
 *  2. Verify token with /auth/me in background
 *  3. If 401 → try /auth/refresh (uses httpOnly cookie)
 *  4. If refresh succeeds → new accessToken, stay logged in
 *  5. If refresh fails   → clear session, redirect to login
 *
 * Proactive refresh:
 *  - Every 12 minutes silently refresh the access token
 *  - This keeps the session alive as long as the refresh token (7 days) is valid
 *  - Works on desktop AND mobile (PWA / saved to home screen)
 */

const ACCESS_TOKEN_KEY = 'crm_access_token';
const USER_KEY         = 'crm_user';
const REFRESH_INTERVAL = 12 * 60 * 1000; // 12 minutes (access token = 15 min)

export function AuthProvider({ children }) {
  // Initialise from localStorage immediately — no flash of unauthenticated state
  const [user, setUser] = useState(() => {
    try {
      const stored = localStorage.getItem(USER_KEY);
      return stored ? JSON.parse(stored) : null;
    } catch { return null; }
  });

  // loading = true only while we verify the stored session on first mount
  const [loading, setLoading]     = useState(true);
  const refreshTimerRef           = useRef(null);

  /* ── Persist user to localStorage whenever it changes ── */
  const persistUser = useCallback((u) => {
    if (u) {
      localStorage.setItem(USER_KEY, JSON.stringify(u));
    } else {
      localStorage.removeItem(USER_KEY);
      localStorage.removeItem(ACCESS_TOKEN_KEY);
    }
    setUser(u);
  }, []);

  /* ── Silently refresh access token using httpOnly cookie ── */
  const silentRefresh = useCallback(async () => {
    try {
      const res = await api.post('/auth/refresh');
      localStorage.setItem(ACCESS_TOKEN_KEY, res.data.accessToken);
      return true;
    } catch (err) {
      // Network error or server error (Render spin-up) — don't treat as logout
      const isNetworkError = !err.response;
      const isServerError  = err.response?.status >= 500;
      if (isNetworkError || isServerError) return 'network';
      return false;
    }
  }, []);

  /* ── Start proactive refresh timer ── */
  const startRefreshTimer = useCallback(() => {
    // Clear any existing timer
    if (refreshTimerRef.current) clearInterval(refreshTimerRef.current);
    refreshTimerRef.current = setInterval(async () => {
      const ok = await silentRefresh();
      if (!ok) {
        // Genuine 401 from refresh — cookie expired
        clearInterval(refreshTimerRef.current);
        persistUser(null);
      }
      // ok === 'network' means backend unreachable — keep session, retry next interval
    }, REFRESH_INTERVAL);
  }, [silentRefresh, persistUser]);

  /* ── Stop refresh timer ── */
  const stopRefreshTimer = useCallback(() => {
    if (refreshTimerRef.current) {
      clearInterval(refreshTimerRef.current);
      refreshTimerRef.current = null;
    }
  }, []);

  /* ── Verify session on mount ── */
  useEffect(() => {
    const verifySession = async () => {
      const token = localStorage.getItem(ACCESS_TOKEN_KEY);

      if (!token) {
        // No access token — try refresh cookie anyway (returning user, cookie still valid)
        const refreshed = await silentRefresh();
        if (refreshed === true) {
          try {
            const res = await api.get('/auth/me');
            persistUser(res.data.user);
            startRefreshTimer();
          } catch {
            persistUser(null);
          }
        } else if (refreshed === 'network') {
          // Backend unreachable — keep existing localStorage user
          setLoading(false);
          return;
        } else {
          persistUser(null);
        }
        setLoading(false);
        return;
      }

      // We have a token — verify it
      try {
        const res = await api.get('/auth/me');
        persistUser(res.data.user);
        startRefreshTimer();
      } catch (err) {
        if (err.response?.status === 401) {
          // Token expired → try refresh
          const refreshed = await silentRefresh();
          if (refreshed === true) {
            try {
              const res = await api.get('/auth/me');
              persistUser(res.data.user);
              startRefreshTimer();
            } catch {
              persistUser(null);
            }
          } else if (refreshed === 'network') {
            // Backend unreachable — keep existing session
          } else {
            persistUser(null);
          }
        }
        // Network error → keep existing user from localStorage (offline support)
        // Don't clear the session on network errors
      } finally {
        setLoading(false);
      }
    };

    verifySession();

    return () => stopRefreshTimer();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ── Login — Step 1: password → returns otpToken ── */
  const login = useCallback(async (email, password) => {
    const res = await api.post('/auth/login', { email, password });
    return res.data; // { otpToken, emailHint, message }
  }, []);

  /* ── Login — Step 2: OTP verify → full session ── */
  const verifyOtp = useCallback(async (otpToken, otp) => {
    const res = await api.post('/auth/verify-otp', { otpToken, otp });
    localStorage.setItem(ACCESS_TOKEN_KEY, res.data.accessToken);
    persistUser(res.data.user);
    startRefreshTimer();
    return res.data;
  }, [persistUser, startRefreshTimer]);

  /* ── Logout ── */
  const logout = useCallback(async () => {
    stopRefreshTimer();
    try { await api.post('/auth/logout'); } catch { /* ignore */ }
    persistUser(null);
  }, [persistUser, stopRefreshTimer]);

  /* ── Refresh user profile from server ── */
  const refreshUser = useCallback(async () => {
    try {
      const res = await api.get('/auth/me');
      persistUser(res.data.user);
      return res.data.user;
    } catch { return null; }
  }, [persistUser]);

  const value = {
    user,
    loading,
    login,
    verifyOtp,
    logout,
    refreshUser,
    isAuthenticated: !!user,
    isAdmin:    user?.role === 'admin',
    isManager:  user?.role === 'manager',
    isProducer: user?.role === 'producer',
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

export default AuthContext;
