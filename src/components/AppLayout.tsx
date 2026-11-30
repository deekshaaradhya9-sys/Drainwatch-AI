import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Bell,
  Bot,
  CheckCheck,
  Compass,
  Droplets,
  FilePlus2,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Moon,
  ShieldCheck,
  Sun,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import type { NotificationRecord } from '../types/drainwatch';
import { formatRelativeTime } from '../utils/formatters';
import { AIAssistantDrawer } from './AIAssistantDrawer';
import { PWAInstallButton } from './PWAInstallButton';

interface AppLayoutProps {
  title: string;
  breadcrumb: string;
  children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({ title, breadcrumb, children }) => {
  const { user, logout, apiFetch, wsConnected, lastRealtimeEvent } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const navigate = useNavigate();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);

  const loadNotifications = async () => {
    if (!user) return;
    try {
      const data = await apiFetch<{ notifications: NotificationRecord[] }>('/api/notifications');
      setNotifications(data.notifications || []);
    } catch {
      // ignore silent refresh failure
    }
  };

  useEffect(() => {
    loadNotifications();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, lastRealtimeEvent]);

  useEffect(() => {
    setMobileMenuOpen(false);
    setNotifOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const markAllRead = async () => {
    try {
      await apiFetch('/api/notifications/read-all', { method: 'PATCH' });
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch {
      // ignore
    }
  };

  const navItems = [
    { to: '/dashboard', label: 'Citizen Overview', icon: LayoutDashboard, roles: ['citizen', 'staff', 'admin'] },
    { to: '/report', label: 'Report Issue', icon: FilePlus2, roles: ['citizen', 'staff', 'admin'] },
    { to: '/map', label: 'GIS Live Map', icon: MapPin, roles: ['citizen', 'staff', 'admin'] },
    { to: '/tracking', label: 'Track Complaints', icon: Compass, roles: ['citizen', 'staff', 'admin'] },
    { to: '/analysis', label: 'AI Vision Lab', icon: Activity, roles: ['citizen', 'staff', 'admin'] },
    { to: '/analytics', label: 'Analytics & CSV', icon: BarChart3, roles: ['citizen', 'staff', 'admin'] },
    { to: '/maintenance', label: 'Maintenance Portal', icon: Wrench, roles: ['staff', 'admin'] },
    { to: '/admin', label: 'Command Center', icon: ShieldCheck, roles: ['admin'] },
  ];

  const visibleNav = navItems.filter((item) => !user || item.roles.includes(user.role));

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <div className="min-h-[100dvh] flex bg-slate-50 dark:bg-[#070D1A] text-slate-900 dark:text-slate-100 overflow-x-clip">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1324]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800/80">
          <Link to="/" className="flex items-center gap-2.5 whitespace-nowrap">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-cyan-600 text-white">
              <Droplets className="h-4 w-4" />
            </div>
            <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
              DrainWatch AI
            </span>
          </Link>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
            return (
              <Link
                key={item.to}
                to={item.to}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 dark:border-slate-800/80 p-4 space-y-3">
          {user ? (
            <>
              <div className="space-y-0.5">
                <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{user.full_name}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <span className="capitalize">{user.role}</span>
                  <span aria-hidden="true">·</span>
                  <span>{user.is_demo ? 'Demo Sandbox' : 'Live Account'}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" />
                Sign Out
              </button>
            </>
          ) : (
            <Link
              to="/auth"
              className="flex w-full items-center justify-center rounded-lg bg-cyan-600 px-3 py-2 text-xs font-medium text-white hover:bg-cyan-500 transition-colors"
            >
              Sign In / Demo Mode
            </Link>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden bg-slate-950/60 backdrop-blur-xs"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            onClick={(e) => e.stopPropagation()}
            className="w-[min(18rem,85vw)] bg-white dark:bg-[#0B1324] h-[100dvh] flex flex-col border-r border-slate-200 dark:border-slate-800 shadow-2xl"
          >
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
              <Link to="/" onClick={() => setMobileMenuOpen(false)} className="flex items-center gap-2">
                <Droplets className="h-5 w-5 text-cyan-500" />
                <span className="font-display font-bold text-slate-900 dark:text-white">DrainWatch AI</span>
              </Link>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation"
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                const active = location.pathname === item.to || location.pathname.startsWith(`${item.to}/`);
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center gap-3 rounded-lg px-3 py-3 min-h-[44px] text-sm font-medium ${
                      active
                        ? 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </Link>
                );
              })}
            </nav>
            <div className="border-t border-slate-200 dark:border-slate-800 p-4 space-y-3">
              {user && (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">{user.full_name}</p>
                    <p className="text-slate-500 capitalize">
                      {user.role} · {user.is_demo ? 'Demo Sandbox' : 'Live Account'}
                    </p>
                  </div>
                  {wsConnected && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 shrink-0">
                      <span className="h-2 w-2 rounded-full bg-emerald-500" />
                      Sync
                    </span>
                  )}
                </div>
              )}
              {user ? (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2.5 text-xs font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out ({user.role})
                </button>
              ) : (
                <Link
                  to="/auth"
                  onClick={() => setMobileMenuOpen(false)}
                  className="flex w-full min-h-[44px] items-center justify-center rounded-lg bg-cyan-600 px-3 py-2.5 text-xs font-medium text-white"
                >
                  Sign In / Demo Mode
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 flex items-center justify-between gap-2 sm:gap-4 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#0B1324]/90 backdrop-blur-md px-3 sm:px-6 py-2.5 sm:py-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="lg:hidden inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 truncate">{breadcrumb}</p>
              <h1 className="font-display text-sm sm:text-lg font-semibold text-slate-900 dark:text-white truncate">
                {title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
            {user?.is_demo && (
              <span className="hidden sm:inline-flex items-center rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-700 dark:text-amber-300 whitespace-nowrap">
                DEMO DATA
              </span>
            )}

            {user && wsConnected && (
              <span
                title="Real-time WebSocket stream active"
                className="hidden md:inline-flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 whitespace-nowrap"
              >
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                Live Sync
              </span>
            )}

            <PWAInstallButton compact />

            <button
              type="button"
              onClick={() => setAssistantOpen(true)}
              aria-label="Open DrainWatch Assistant"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 sm:px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Bot className="h-4 w-4 text-cyan-500" />
              <span className="hidden sm:inline">Assistant</span>
            </button>

            {user && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((p) => !p)}
                  aria-label="Notifications"
                  className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <Bell className="h-4 w-4" />
                  {unreadCount > 0 && (
                    <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-cyan-600 px-1 text-[10px] font-bold text-white tabular-nums">
                      {unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="fixed inset-x-3 top-14 sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-80 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xl z-50">
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-2.5">
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        Notifications ({unreadCount} unread)
                      </span>
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="inline-flex items-center gap-1 text-xs text-cyan-600 dark:text-cyan-400 hover:underline"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        Mark all read
                      </button>
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      {notifications.length === 0 ? (
                        <p className="p-4 text-xs text-slate-500 text-center">No notifications yet.</p>
                      ) : (
                        notifications.slice(0, 8).map((n) => (
                          <div
                            key={n.id}
                            className={`p-3 text-xs ${n.is_read ? 'opacity-70' : 'bg-cyan-500/5'}`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="font-semibold text-slate-900 dark:text-slate-100">{n.title}</p>
                              <span className="text-[11px] text-slate-400 shrink-0">
                                {formatRelativeTime(n.created_at)}
                              </span>
                            </div>
                            <p className="mt-1 text-slate-600 dark:text-slate-400">{n.message}</p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label="Toggle color theme"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-3.5 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>

      <AIAssistantDrawer open={assistantOpen} onClose={() => setAssistantOpen(false)} />
    </div>
  );
};
