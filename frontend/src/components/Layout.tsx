import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Activity,
  Bell,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock,
  FilePlus2,
  FileText,
  HelpCircle,
  LogOut,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Rows3,
  Search,
  Settings,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { apiFetch, getToken } from '../lib/api';
import { useAppState } from '../lib/appState';
import { useAuth } from '../lib/auth';
import { formatIST } from '../lib/chainage';
import { CommandPalette } from './CommandPalette';
import { ShortcutsModal } from './ShortcutsModal';

interface NavGroup {
  section: string;
  items: { to: string; label: string; icon: React.ReactNode; end?: boolean }[];
}

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const {
    theme,
    toggleTheme,
    density,
    toggleDensity,
    sidebarCollapsed,
    setSidebarCollapsed,
    packages,
    selectedPackage,
    setSelectedPackageId,
    toasts,
    dismissToast,
  } = useAppState();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [cmdOpen, setCmdOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const lastKeyRef = useRef<{ key: string; ts: number } | null>(null);

  const devClockQuery = useQuery({
    queryKey: ['dev-clock'],
    queryFn: () =>
      apiFetch<{ enabled: boolean; nowFormatted: string; isShifted: boolean }>('/dev/clock'),
    enabled: Boolean(user),
    refetchInterval: 15_000,
  });

  const handleResetClock = async () => {
    await apiFetch('/dev/clock', {
      method: 'POST',
      body: JSON.stringify({ reset: true }),
    });
    await queryClient.invalidateQueries({ queryKey: ['dev-clock'] });
  };

  // B8: In-app notifications
  const notifQuery = useQuery({
    queryKey: ['notifications'],
    queryFn: () =>
      apiFetch<{
        notifications: {
          id: number;
          rfi_id: number | null;
          title: string;
          body: string;
          read_at: string | null;
          created_at: string;
        }[];
        unreadCount: number;
      }>('/notifications'),
    enabled: Boolean(user),
    refetchInterval: 30_000,
  });

  const markAllRead = async () => {
    await apiFetch('/notifications/mark-all-read', { method: 'POST' });
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  // B9: Live SSE updates
  useEffect(() => {
    const token = getToken();
    if (!user || !token) return;
    const base = import.meta.env.VITE_API_URL || 'http://localhost:4000/api/v1';
    const es = new EventSource(`${base}/events?token=${encodeURIComponent(token)}`);
    const onRfiChanged = (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data) as { rfiId?: number };
        void queryClient.invalidateQueries({ queryKey: ['rfis'] });
        void queryClient.invalidateQueries({ queryKey: ['queue-rfis'] });
        void queryClient.invalidateQueries({ queryKey: ['progress'] });
        void queryClient.invalidateQueries({ queryKey: ['strip'] });
        void queryClient.invalidateQueries({ queryKey: ['plan-vs-actual'] });
        void queryClient.invalidateQueries({ queryKey: ['stuck'] });
        void queryClient.invalidateQueries({ queryKey: ['notifications'] });
        if (data.rfiId) {
          void queryClient.invalidateQueries({ queryKey: ['rfi', String(data.rfiId)] });
        }
      } catch {
        // ignore parse error
      }
    };
    es.addEventListener('rfi_changed', onRfiChanged);
    return () => {
      es.removeEventListener('rfi_changed', onRfiChanged);
      es.close();
    };
  }, [user, queryClient]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
        return;
      }
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (inInput) return;

      if (e.key === '/') {
        e.preventDefault();
        setCmdOpen(true);
        return;
      }
      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      const lower = e.key.toLowerCase();
      if (lower === 'n' && (user?.role === 'CONTRACTOR' || user?.role === 'ADMIN')) {
        e.preventDefault();
        navigate('/rfis/new');
        return;
      }
      const now = Date.now();
      if (lastKeyRef.current && lastKeyRef.current.key === 'g' && now - lastKeyRef.current.ts < 900) {
        if (lower === 'd') {
          e.preventDefault();
          navigate('/dashboard');
        } else if (lower === 'r') {
          e.preventDefault();
          navigate('/rfis');
        }
        lastKeyRef.current = null;
        return;
      }
      if (lower === 'g') {
        lastKeyRef.current = { key: 'g', ts: now };
      } else {
        lastKeyRef.current = null;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, user]);

  const navGroups = useMemo<NavGroup[]>(() => {
    if (!user) return [];
    const workItems: NavGroup['items'] = [
      { to: '/rfis', label: 'RFI Register', icon: <FileText className="w-4 h-4" />, end: true },
    ];
    if (user.role === 'CONTRACTOR' || user.role === 'ADMIN') {
      workItems.push({
        to: '/rfis/new',
        label: 'Raise RFI',
        icon: <FilePlus2 className="w-4 h-4" />,
      });
    }
    if (user.role === 'ENGINEER' || user.role === 'ADMIN') {
      workItems.push({
        to: '/queue',
        label: 'Inspection Queue',
        icon: <ClipboardCheck className="w-4 h-4" />,
      });
    }

    const progressItems: NavGroup['items'] = [
      {
        to: '/dashboard',
        label: 'Progress Dashboard',
        icon: <Activity className="w-4 h-4" />,
      },
    ];
    if (user.role === 'PM' || user.role === 'ADMIN') {
      progressItems.push({
        to: '/plans',
        label: 'Plan Upload',
        icon: <Upload className="w-4 h-4" />,
      });
    }

    const groups: NavGroup[] = [
      { section: 'Work', items: workItems },
      { section: 'Progress', items: progressItems },
    ];
    if (user.role === 'ADMIN') {
      groups.push({
        section: 'Admin',
        items: [
          {
            to: '/admin',
            label: 'System Admin',
            icon: <Settings className="w-4 h-4" />,
          },
        ],
      });
    }
    return groups;
  }, [user]);

  const breadcrumbs = useMemo(() => {
    const path = location.pathname;
    if (path.startsWith('/dashboard')) return ['Progress', 'Dashboard'];
    if (path === '/rfis/new') return ['Work', 'RFI Register', 'Raise RFI'];
    if (path.startsWith('/rfis/')) return ['Work', 'RFI Register', 'Detail'];
    if (path.startsWith('/rfis')) return ['Work', 'RFI Register'];
    if (path.startsWith('/queue')) return ['Work', 'Inspection Queue'];
    if (path.startsWith('/plans')) return ['Progress', 'Plan Upload'];
    if (path.startsWith('/admin')) return ['Admin', 'System'];
    return ['Control Room'];
  }, [location.pathname]);

  if (!user) return <>{children}</>;

  return (
    <div className="min-h-screen flex bg-canvas text-ink-primary">
      {/* Left Sidebar */}
      <aside
        className={`shrink-0 flex flex-col bg-[var(--bg-sidebar)] text-[var(--text-sidebar)] border-r border-[var(--border-sidebar)] transition-[width] duration-150 ${
          sidebarCollapsed ? 'w-[56px]' : 'w-[224px]'
        }`}
      >
        <div className="h-12 px-3 flex items-center justify-between border-b border-[var(--border-sidebar)]">
          <Link to="/" className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-[2px] bg-accent shrink-0" />
            {!sidebarCollapsed && (
              <span className="font-semibold text-[13px] tracking-tight truncate">
                RFI CONTROL
              </span>
            )}
          </Link>
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="p-1 rounded-sm text-[var(--text-sidebar-muted)] hover:text-white hover:bg-[var(--bg-sidebar-hover)]"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        </div>

        <nav className="flex-1 py-3 px-2 space-y-4 overflow-y-auto" aria-label="Primary">
          {navGroups.map((group) => (
            <div key={group.section}>
              {!sidebarCollapsed && (
                <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--text-sidebar-muted)]">
                  {group.section}
                </div>
              )}
              <div className="space-y-0.5">
                {group.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    title={sidebarCollapsed ? item.label : undefined}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 px-2.5 py-2 rounded-sm text-[13px] font-medium transition-colors ${
                        isActive
                          ? 'bg-[var(--bg-sidebar-active)] text-white border-l-2 border-accent'
                          : 'text-[var(--text-sidebar-muted)] hover:text-white hover:bg-[var(--bg-sidebar-hover)]'
                      }`
                    }
                  >
                    <span className="shrink-0">{item.icon}</span>
                    {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        {/* User footer */}
        <div className="p-2.5 border-t border-[var(--border-sidebar)]">
          {!sidebarCollapsed ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-white truncate">{user.name}</div>
                <div className="text-[11px] text-[var(--text-sidebar-muted)] truncate">
                  {user.role}
                  {user.companyName ? ` · ${user.companyName}` : ''}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  logout();
                  navigate('/login');
                }}
                title="Sign out"
                aria-label="Sign out"
                className="p-1.5 rounded-sm text-[var(--text-sidebar-muted)] hover:text-white hover:bg-[var(--bg-sidebar-hover)] shrink-0"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                logout();
                navigate('/login');
              }}
              title="Sign out"
              aria-label="Sign out"
              className="w-full flex justify-center p-1.5 rounded-sm text-[var(--text-sidebar-muted)] hover:text-white hover:bg-[var(--bg-sidebar-hover)]"
            >
              <LogOut className="w-4 h-4" />
            </button>
          )}
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="h-12 px-4 bg-surface border-b border-line-subtle flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {/* Package Switcher */}
            {packages.length > 0 && (
              <DropdownMenu.Root>
                <DropdownMenu.Trigger asChild>
                  <button
                    type="button"
                    className="flex items-center gap-2 px-2.5 py-1 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-[13px] font-medium text-ink-primary shrink-0"
                  >
                    <span className="font-mono font-semibold text-accent-fg">
                      {selectedPackage?.code ?? 'PKG'}
                    </span>
                    <span className="hidden md:inline text-ink-secondary truncate max-w-[180px]">
                      {selectedPackage?.contractor_company_name || selectedPackage?.name}
                    </span>
                    <ChevronDown className="w-3.5 h-3.5 text-ink-muted" />
                  </button>
                </DropdownMenu.Trigger>
                <DropdownMenu.Portal>
                  <DropdownMenu.Content
                    align="start"
                    sideOffset={6}
                    className="z-50 min-w-[260px] rounded-md border border-line-strong bg-elevated p-1 shadow-[var(--shadow-overlay)]"
                  >
                    <div className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                      Active Package
                    </div>
                    {packages.map((pkg) => (
                      <DropdownMenu.Item
                        key={pkg.id}
                        onSelect={() => setSelectedPackageId(pkg.id)}
                        className={`flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-sm text-[13px] cursor-pointer outline-none ${
                          pkg.id === selectedPackage?.id
                            ? 'bg-accent-subtle text-ink-primary font-medium'
                            : 'text-ink-secondary hover:bg-muted'
                        }`}
                      >
                        <div>
                          <span className="font-mono font-semibold mr-2">{pkg.code}</span>
                          <span>{pkg.name}</span>
                        </div>
                        <span className="text-[11px] font-mono text-ink-muted">
                          {pkg.start_m / 1000}–{pkg.end_m / 1000} km
                        </span>
                      </DropdownMenu.Item>
                    ))}
                  </DropdownMenu.Content>
                </DropdownMenu.Portal>
              </DropdownMenu.Root>
            )}

            {/* Breadcrumbs */}
            <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1.5 text-[12px] text-ink-muted truncate">
              {breadcrumbs.map((crumb, i) => (
                <React.Fragment key={crumb}>
                  {i > 0 && <ChevronRight className="w-3.5 h-3.5 shrink-0" />}
                  <span
                    className={
                      i === breadcrumbs.length - 1 ? 'text-ink-primary font-medium' : 'truncate'
                    }
                  >
                    {crumb}
                  </span>
                </React.Fragment>
              ))}
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Global Search / Command Palette Trigger */}
            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="flex items-center gap-2 px-2.5 py-1 rounded-sm border border-line-subtle bg-elevated hover:border-line-strong text-[12px] text-ink-muted w-[170px] lg:w-[230px] justify-between"
            >
              <span className="flex items-center gap-1.5 truncate">
                <Search className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Search RFIs, screens...</span>
              </span>
              <kbd className="hidden md:inline px-1 py-0.2 text-[10px] font-mono rounded-sm bg-muted border border-line-subtle">
                Ctrl K
              </kbd>
            </button>

            {/* Notifications Bell (B8) */}
            <Popover.Root>
              <Popover.Trigger asChild>
                <button
                  type="button"
                  aria-label="Notifications"
                  className="relative p-1.5 rounded-sm border border-line-subtle bg-elevated hover:bg-muted text-ink-secondary"
                >
                  <Bell className="w-4 h-4" />
                  {(notifQuery.data?.unreadCount ?? 0) > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-accent text-accent-text text-[10px] font-mono font-bold flex items-center justify-center">
                      {notifQuery.data!.unreadCount}
                    </span>
                  )}
                </button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  align="end"
                  sideOffset={6}
                  className="z-50 w-[320px] rounded-md border border-line-strong bg-elevated p-3 shadow-[var(--shadow-overlay)]"
                >
                  <div className="flex items-center justify-between pb-2 border-b border-line-subtle">
                    <span className="text-[12px] font-semibold uppercase tracking-wider text-ink-muted">
                      Notifications
                    </span>
                    {(notifQuery.data?.unreadCount ?? 0) > 0 && (
                      <button
                        type="button"
                        onClick={() => void markAllRead()}
                        className="text-[11px] text-accent-fg hover:underline font-medium"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-[300px] overflow-y-auto divide-y divide-line-subtle">
                    {(notifQuery.data?.notifications ?? []).length === 0 ? (
                      <div className="py-5 text-center text-[13px] text-ink-muted">
                        No notifications yet.
                      </div>
                    ) : (
                      notifQuery.data!.notifications.map((n) => (
                        <Link
                          key={n.id}
                          to={n.rfi_id ? `/rfis/${n.rfi_id}` : '/rfis'}
                          className={`block py-2 px-1 text-[12px] hover:bg-muted rounded-sm ${
                            n.read_at ? 'opacity-70' : 'font-medium'
                          }`}
                        >
                          <div className="text-ink-primary">{n.title}</div>
                          <div className="text-ink-secondary truncate">{n.body}</div>
                          <div className="text-[10px] font-mono text-ink-muted mt-0.5">
                            {formatIST(n.created_at)}
                          </div>
                        </Link>
                      ))
                    )}
                  </div>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>

            {/* Density Toggle */}
            <button
              type="button"
              onClick={toggleDensity}
              title={`Table density: ${density} (click to switch)`}
              aria-label={`Table density: ${density}`}
              className="hidden sm:flex items-center gap-1 px-2 py-1 rounded-sm border border-line-subtle bg-elevated hover:bg-muted text-[12px] text-ink-secondary"
            >
              <Rows3 className="w-3.5 h-3.5" />
              <span className="capitalize">{density}</span>
            </button>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
              aria-label={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`}
              className="p-1.5 rounded-sm border border-line-subtle bg-elevated hover:bg-muted text-ink-secondary"
            >
              {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>

            {/* Help / Shortcuts */}
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
              className="p-1.5 rounded-sm border border-line-subtle bg-elevated hover:bg-muted text-ink-secondary"
            >
              <HelpCircle className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Simulated Dev Clock Banner (B6) */}
        {devClockQuery.data?.isShifted && (
          <div
            role="status"
            className="bg-accent text-accent-text px-4 py-1.5 text-[12px] font-medium flex items-center justify-between gap-3 border-b border-line-strong"
          >
            <div className="flex items-center gap-2 font-mono">
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span>Simulated time: {devClockQuery.data.nowFormatted}</span>
            </div>
            {user.role === 'ADMIN' && (
              <button
                type="button"
                onClick={() => void handleResetClock()}
                className="px-2 py-0.5 rounded-sm bg-[var(--bg-sidebar)] text-white text-[11px] font-semibold hover:opacity-90"
              >
                Reset Clock
              </button>
            )}
          </div>
        )}

        {/* Main Workspace */}
        <main className="flex-1 p-4 md:p-5 max-w-[1600px] w-full mx-auto">{children}</main>
      </div>

      {/* Command Palette & Shortcuts */}
      <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} />
      <ShortcutsModal open={shortcutsOpen} onOpenChange={setShortcutsOpen} />

      {/* Toast Viewport */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-[360px]"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md border text-[13px] shadow-[var(--shadow-overlay)] ${
                t.kind === 'error'
                  ? 'bg-[var(--status-rejected-bg)] text-[var(--status-rejected-fg)] border-[var(--status-rejected-border)]'
                  : t.kind === 'success'
                    ? 'bg-[var(--status-approved-bg)] text-[var(--status-approved-fg)] border-[var(--status-approved-border)]'
                    : 'bg-elevated text-ink-primary border-line-strong'
              }`}
            >
              <span>{t.message}</span>
              <button
                type="button"
                onClick={() => dismissToast(t.id)}
                aria-label="Dismiss notification"
                className="opacity-70 hover:opacity-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
