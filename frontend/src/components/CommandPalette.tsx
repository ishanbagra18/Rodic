import { useEffect, useMemo, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  FilePlus2,
  FileText,
  FolderKanban,
  Search,
  Settings,
  SunMoon,
  Upload,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAppState } from '../lib/appState';
import { useAuth } from '../lib/auth';
import { formatRange, formatRfiNo } from '../lib/chainage';

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface QuickRfi {
  id: number;
  rfi_no: string;
  revision: number;
  package_code: string;
  layer_name: string;
  start_m: number;
  end_m: number;
  status: string;
}

export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { packages, setSelectedPackageId, toggleTheme, toggleDensity } = useAppState();

  const rfisQuery = useQuery({
    queryKey: ['cmd-rfis'],
    queryFn: () => apiFetch<{ rfis: QuickRfi[] }>('/rfis?limit=100'),
    enabled: open && Boolean(user),
    staleTime: 15_000,
  });

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIndex(0);
    }
  }, [open]);

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list: {
      id: string;
      group: string;
      label: string;
      meta?: string;
      icon: React.ReactNode;
      run: () => void;
    }[] = [];

    const navActions = [
      {
        id: 'nav-dashboard',
        group: 'Screens',
        label: 'Progress Dashboard',
        meta: 'G D',
        icon: <Activity className="w-4 h-4" />,
        run: () => navigate('/dashboard'),
      },
      {
        id: 'nav-rfis',
        group: 'Screens',
        label: 'RFI Register',
        meta: 'G R',
        icon: <FileText className="w-4 h-4" />,
        run: () => navigate('/rfis'),
      },
      ...(user?.role === 'CONTRACTOR' || user?.role === 'ADMIN'
        ? [
            {
              id: 'nav-new-rfi',
              group: 'Actions',
              label: 'Raise RFI',
              meta: 'N',
              icon: <FilePlus2 className="w-4 h-4" />,
              run: () => navigate('/rfis/new'),
            },
          ]
        : []),
      ...(user?.role === 'PM' || user?.role === 'ADMIN'
        ? [
            {
              id: 'nav-plans',
              group: 'Screens',
              label: 'Upload Monthly Plans',
              icon: <Upload className="w-4 h-4" />,
              run: () => navigate('/plans'),
            },
          ]
        : []),
      ...(user?.role === 'ADMIN'
        ? [
            {
              id: 'nav-admin',
              group: 'Screens',
              label: 'System Admin',
              icon: <Settings className="w-4 h-4" />,
              run: () => navigate('/admin'),
            },
          ]
        : []),
      ...packages.map((p) => ({
        id: `pkg-${p.id}`,
        group: 'Switch Package',
        label: `${p.code} — ${p.name}`,
        meta: p.contractor_company_name || `${p.start_m / 1000}–${p.end_m / 1000} km`,
        icon: <FolderKanban className="w-4 h-4" />,
        run: () => setSelectedPackageId(p.id),
      })),
      {
        id: 'pref-theme',
        group: 'Preferences',
        label: 'Toggle Light / Dark Theme',
        icon: <SunMoon className="w-4 h-4" />,
        run: () => toggleTheme(),
      },
      {
        id: 'pref-density',
        group: 'Preferences',
        label: 'Toggle Table Density (Compact / Comfortable)',
        icon: <Settings className="w-4 h-4" />,
        run: () => toggleDensity(),
      },
    ];

    for (const item of navActions) {
      if (!q || item.label.toLowerCase().includes(q) || item.group.toLowerCase().includes(q)) {
        list.push(item);
      }
    }

    const rfis = rfisQuery.data?.rfis ?? [];
    for (const r of rfis) {
      const no = formatRfiNo(r.rfi_no, r.revision);
      const hay = `${no} ${r.package_code} ${r.layer_name} ${r.status}`.toLowerCase();
      if (!q || hay.includes(q)) {
        list.push({
          id: `rfi-${r.id}`,
          group: 'RFIs',
          label: `${no} · ${r.layer_name}`,
          meta: `${r.package_code} · ${formatRange(r.start_m, r.end_m)} · ${r.status}`,
          icon: <FileText className="w-4 h-4" />,
          run: () => navigate(`/rfis/${r.id}`),
        });
      }
      if (list.length >= 20) break;
    }

    return list;
  }, [query, navigate, user, packages, setSelectedPackageId, toggleTheme, toggleDensity, rfisQuery.data]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].run();
      onOpenChange(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50 transition-opacity duration-150" />
        <Dialog.Content
          aria-describedby={undefined}
          onKeyDown={handleKeyDown}
          className="fixed left-1/2 top-[14%] z-50 w-[92vw] max-w-[580px] -translate-x-1/2 rounded-md border border-line-strong bg-elevated shadow-[var(--shadow-overlay)] overflow-hidden"
        >
          <Dialog.Title className="sr-only">Command Palette</Dialog.Title>
          <div className="flex items-center gap-2.5 px-3.5 py-2.5 border-b border-line-subtle">
            <Search className="w-4 h-4 text-ink-muted shrink-0" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Jump to RFI number, screen, or package..."
              className="w-full bg-transparent text-[14px] text-ink-primary placeholder:text-ink-muted focus:outline-none"
            />
            <kbd className="px-1.5 py-0.5 text-[11px] font-mono rounded-sm border border-line-subtle bg-muted text-ink-secondary">
              ESC
            </kbd>
          </div>
          <div className="max-h-[360px] overflow-y-auto py-1.5">
            {items.length === 0 ? (
              <div className="px-4 py-8 text-center text-[13px] text-ink-muted">
                No matching RFIs, screens, or commands.
              </div>
            ) : (
              items.map((item, idx) => (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    item.run();
                    onOpenChange(false);
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-2 text-left text-[13px] transition-colors ${
                    idx === activeIndex
                      ? 'bg-accent-subtle text-ink-primary'
                      : 'text-ink-secondary hover:bg-muted'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <span className="text-ink-muted shrink-0">{item.icon}</span>
                    <span className="truncate font-medium text-ink-primary">{item.label}</span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0">
                    {item.meta && (
                      <span className="text-[11px] font-mono text-ink-muted">{item.meta}</span>
                    )}
                    <span className="text-[11px] uppercase tracking-wider text-ink-muted">
                      {item.group}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
