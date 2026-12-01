import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from './api';
import { useAuth } from './auth';

export type ThemeMode = 'light' | 'dark';
export type DensityMode = 'compact' | 'comfortable';

export interface PackageSummary {
  id: number;
  code: string;
  name: string;
  start_m: number;
  end_m: number;
  contractor_company_name?: string;
}

export interface ToastItem {
  id: string;
  kind: 'success' | 'error' | 'info';
  message: string;
}

interface AppStateContextValue {
  theme: ThemeMode;
  toggleTheme: () => void;
  density: DensityMode;
  toggleDensity: () => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (v: boolean) => void;
  selectedPackageId: number | null;
  setSelectedPackageId: (id: number) => void;
  packages: PackageSummary[];
  selectedPackage: PackageSummary | null;
  toasts: ToastItem[];
  pushToast: (kind: ToastItem['kind'], message: string) => void;
  dismissToast: (id: string) => void;
}

const AppStateContext = createContext<AppStateContextValue | undefined>(undefined);

export function AppStateProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();

  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('rfi_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  const [density, setDensity] = useState<DensityMode>(() => {
    const saved = localStorage.getItem('rfi_density');
    return saved === 'comfortable' ? 'comfortable' : 'compact';
  });

  const [sidebarCollapsed, setSidebarCollapsedState] = useState<boolean>(() => {
    return localStorage.getItem('rfi_sidebar_collapsed') === '1';
  });

  const [selectedPackageId, setSelectedPackageIdState] = useState<number | null>(() => {
    const saved = localStorage.getItem('rfi_package_id');
    return saved ? Number(saved) : null;
  });

  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    localStorage.setItem('rfi_theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.setAttribute('data-density', density);
    localStorage.setItem('rfi_density', density);
  }, [density]);

  const setSidebarCollapsed = useCallback((v: boolean) => {
    setSidebarCollapsedState(v);
    localStorage.setItem('rfi_sidebar_collapsed', v ? '1' : '0');
  }, []);

  const packagesQuery = useQuery({
    queryKey: ['packages'],
    queryFn: () => apiFetch<{ packages: PackageSummary[] }>('/packages'),
    enabled: Boolean(user),
  });

  const packages = packagesQuery.data?.packages ?? [];

  useEffect(() => {
    if (packages.length > 0) {
      const exists = packages.some((p) => p.id === selectedPackageId);
      if (!exists) {
        setSelectedPackageIdState(packages[0].id);
        localStorage.setItem('rfi_package_id', String(packages[0].id));
      }
    }
  }, [packages, selectedPackageId]);

  const setSelectedPackageId = useCallback((id: number) => {
    setSelectedPackageIdState(id);
    localStorage.setItem('rfi_package_id', String(id));
  }, []);

  const selectedPackage = packages.find((p) => p.id === selectedPackageId) ?? packages[0] ?? null;

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const toggleDensity = useCallback(() => {
    setDensity((prev) => (prev === 'compact' ? 'comfortable' : 'compact'));
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback((kind: ToastItem['kind'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, kind, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  return (
    <AppStateContext.Provider
      value={{
        theme,
        toggleTheme,
        density,
        toggleDensity,
        sidebarCollapsed,
        setSidebarCollapsed,
        selectedPackageId,
        setSelectedPackageId,
        packages,
        selectedPackage,
        toasts,
        pushToast,
        dismissToast,
      }}
    >
      {children}
    </AppStateContext.Provider>
  );
}

export function useAppState(): AppStateContextValue {
  const ctx = useContext(AppStateContext);
  if (!ctx) throw new Error('useAppState must be used within AppStateProvider');
  return ctx;
}
