import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import api from '../services/api.js';
import { useAuth } from './AuthContext.jsx';

const NotificationContext = createContext(null);

const POLL_INTERVAL_MS = 60_000;   // 60 seconds
const MAX_STORED_IDS   = 300;      // keep localStorage small

export function NotificationProvider({ children }) {
  const { isAuthenticated } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount]     = useState(0);
  const [summary, setSummary]             = useState({});
  const [loading, setLoading]             = useState(false);
  const [panelOpen, setPanelOpen]         = useState(false);

  const [readIds, setReadIds] = useState(() => {
    try {
      const stored = JSON.parse(localStorage.getItem('crm_notif_read') || '[]');
      return new Set(stored.slice(-MAX_STORED_IDS));
    } catch { return new Set(); }
  });

  const intervalRef      = useRef(null);
  const isFetchingRef    = useRef(false); // prevent concurrent fetches
  const visibilityRef    = useRef(!document.hidden);

  const saveReadIds = useCallback((ids) => {
    try {
      localStorage.setItem('crm_notif_read', JSON.stringify([...ids].slice(-MAX_STORED_IDS)));
    } catch {}
  }, []);

  const applyReadState = useCallback((items, currentReadIds) => {
    const withRead = items.map((n) => ({ ...n, read: currentReadIds.has(n.id) }));
    return { withRead, count: withRead.filter((n) => !n.read).length };
  }, []);

  const fetchNotifications = useCallback(async () => {
    if (!isAuthenticated) return;
    if (isFetchingRef.current) return;        // skip if already in flight
    if (!visibilityRef.current) return;       // skip if tab/app is hidden

    const token = localStorage.getItem('crm_access_token');
    if (!token) return;

    isFetchingRef.current = true;
    setLoading(true);
    try {
      const res = await api.get('/notifications');
      const { notifications: items = [], summary: sum = {} } = res.data;
      setReadIds((currentIds) => {
        const { withRead, count } = applyReadState(items, currentIds);
        setNotifications(withRead);
        setSummary(sum);
        setUnreadCount(count);
        return currentIds;
      });
    } catch (err) {
      if (err?.response?.status !== 401) {
        console.warn('[notifications] fetch failed:', err?.response?.status);
      }
    } finally {
      isFetchingRef.current = false;
      setLoading(false);
    }
  }, [isAuthenticated, applyReadState]);

  // ── Poll only when tab/app is visible ────────────────────────
  useEffect(() => {
    const handleVisibility = () => {
      visibilityRef.current = !document.hidden;
      // Resume polling immediately when tab becomes visible again
      if (!document.hidden && isAuthenticated) {
        fetchNotifications();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [isAuthenticated, fetchNotifications]);

  // ── Start / stop interval ─────────────────────────────────────
  useEffect(() => {
    if (!isAuthenticated) {
      setNotifications([]);
      setUnreadCount(0);
      clearInterval(intervalRef.current);
      return;
    }
    fetchNotifications();
    intervalRef.current = setInterval(() => {
      // Only fire when visible
      if (!document.hidden) fetchNotifications();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(intervalRef.current);
  }, [isAuthenticated, fetchNotifications]);

  const markAsRead = useCallback((id) => {
    setReadIds((prev) => {
      const next = new Set(prev);
      next.add(id);
      saveReadIds(next);
      setNotifications((ns) => ns.map((n) => n.id === id ? { ...n, read: true } : n));
      setUnreadCount((c) => Math.max(0, c - 1));
      return next;
    });
  }, [saveReadIds]);

  const markAllAsRead = useCallback(() => {
    setNotifications((ns) => {
      const next = new Set(readIds);
      ns.forEach((n) => next.add(n.id));
      saveReadIds(next);
      setReadIds(next);
      setUnreadCount(0);
      return ns.map((n) => ({ ...n, read: true }));
    });
  }, [readIds, saveReadIds]);

  const openPanel   = useCallback(() => setPanelOpen(true),  []);
  const closePanel  = useCallback(() => setPanelOpen(false), []);
  const togglePanel = useCallback(() => setPanelOpen((o) => !o), []);

  useEffect(() => {
    if (!panelOpen) return;
    const t = setTimeout(() => markAllAsRead(), 3000);
    return () => clearTimeout(t);
  }, [panelOpen, markAllAsRead]);

  return (
    <NotificationContext.Provider value={{
      notifications, unreadCount, summary, loading,
      panelOpen, openPanel, closePanel, togglePanel,
      markAsRead, markAllAsRead, refresh: fetchNotifications,
    }}>
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const ctx = useContext(NotificationContext);
  if (!ctx) throw new Error('useNotifications must be used within NotificationProvider');
  return ctx;
}

export default NotificationContext;
