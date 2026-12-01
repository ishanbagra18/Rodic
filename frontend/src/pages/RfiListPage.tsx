import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, ArrowUpDown, Download, FilePlus2, RotateCcw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../components/StatusBadge';
import { apiFetch, getToken } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatIST, formatRange, formatRfiNo } from '../lib/chainage';

export interface RfiItem {
  id: number;
  rfi_no: string;
  revision: number;
  package_id: number;
  package_code: string;
  layer_id: number;
  layer_name: string;
  start_m: number;
  end_m: number;
  status: string;
  contractor_name: string;
  engineer_name: string | null;
  submitted_at: string | null;
  created_at: string;
}

export interface PackageItem {
  id: number;
  code: string;
  name: string;
  start_m: number;
  end_m: number;
  contractor_company_name?: string;
}

export interface LayerItem {
  id: number;
  name: string;
  seq: number;
}

const STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'SCHEDULED',
  'INSPECTED',
  'APPROVED',
  'PARTLY_APPROVED',
  'REJECTED',
];

type SavedView = 'all' | 'my_open' | 'overdue' | 'returned';
type SortField = 'rfi_no' | 'layer' | 'start_m' | 'length' | 'status' | 'submitted_at';

function statusFillColor(status: string): string {
  if (status === 'APPROVED' || status === 'PARTLY_APPROVED') return 'var(--status-approved-fill)';
  if (status === 'REJECTED') return 'var(--status-rejected-fill)';
  if (status === 'SUBMITTED' || status === 'SCHEDULED' || status === 'INSPECTED') {
    return 'var(--status-inspection-fill)';
  }
  return 'var(--text-muted)';
}

function LocationMiniBar({
  startM,
  endM,
  pkgEndM = 20000,
  status,
}: {
  startM: number;
  endM: number;
  pkgEndM?: number;
  status: string;
}) {
  const total = Math.max(1000, pkgEndM);
  const leftPct = Math.max(0, Math.min(100, (startM / total) * 100));
  const widthPct = Math.max(2.5, Math.min(100 - leftPct, ((endM - startM) / total) * 100));

  return (
    <div
      className="w-[88px] h-2.5 rounded-[2px] bg-muted border border-line-subtle relative overflow-hidden"
      title={`${formatRange(startM, endM)} of 0+000–${total / 1000}+000`}
      aria-label={`Position ${formatRange(startM, endM)}`}
    >
      <div
        style={{
          left: `${leftPct}%`,
          width: `${widthPct}%`,
          backgroundColor: statusFillColor(status),
        }}
        className="absolute top-0 bottom-0 rounded-[1px]"
      />
    </div>
  );
}

export function RfiListPage() {
  const { user } = useAuth();
  const [pkgFilter, setPkgFilter] = useState('');
  const [layerFilter, setLayerFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [engineerFilter, setEngineerFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [savedView, setSavedView] = useState<SavedView>('all');
  const [sortField, setSortField] = useState<SortField>('submitted_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const packagesQuery = useQuery({
    queryKey: ['packages'],
    queryFn: () => apiFetch<{ packages: PackageItem[] }>('/packages'),
  });

  const layersQuery = useQuery({
    queryKey: ['layers'],
    queryFn: () => apiFetch<{ layers: LayerItem[] }>('/layers'),
  });

  const rfisQuery = useQuery({
    queryKey: ['rfis', pkgFilter, layerFilter, statusFilter],
    queryFn: () => {
      const params = new URLSearchParams();
      if (pkgFilter) params.set('package', pkgFilter);
      if (layerFilter) params.set('layer', layerFilter);
      if (statusFilter) params.set('status', statusFilter);
      const qs = params.toString();
      return apiFetch<{ rfis: RfiItem[] }>(`/rfis${qs ? `?${qs}` : ''}`);
    },
  });

  const getAgeHours = (rfi: RfiItem): number | null => {
    if (!rfi.submitted_at) return null;
    return Math.max(0, (Date.now() - new Date(rfi.submitted_at).getTime()) / (1000 * 60 * 60));
  };

  const isOverdue = (rfi: RfiItem): boolean => {
    const h = getAgeHours(rfi);
    if (h === null) return false;
    return (rfi.status === 'SUBMITTED' || rfi.status === 'SCHEDULED') && h > 48;
  };

  const engineers = useMemo(() => {
    const names = new Set<string>();
    for (const r of rfisQuery.data?.rfis ?? []) {
      if (r.engineer_name) names.add(r.engineer_name);
    }
    return Array.from(names).sort();
  }, [rfisQuery.data]);

  const filteredAndSorted = useMemo(() => {
    let list = [...(rfisQuery.data?.rfis ?? [])];

    if (savedView === 'my_open') {
      list = list.filter((r) => ['DRAFT', 'SUBMITTED', 'SCHEDULED', 'INSPECTED'].includes(r.status));
    } else if (savedView === 'overdue') {
      list = list.filter((r) => isOverdue(r));
    } else if (savedView === 'returned') {
      list = list.filter((r) => r.status === 'REJECTED');
    }

    if (engineerFilter) {
      list = list.filter((r) => r.engineer_name === engineerFilter);
    }
    if (fromDate) {
      const minTs = new Date(`${fromDate}T00:00:00`).getTime();
      list = list.filter((r) => new Date(r.submitted_at ?? r.created_at).getTime() >= minTs);
    }
    if (toDate) {
      const maxTs = new Date(`${toDate}T23:59:59`).getTime();
      list = list.filter((r) => new Date(r.submitted_at ?? r.created_at).getTime() <= maxTs);
    }

    list.sort((a, b) => {
      let cmp = 0;
      if (sortField === 'rfi_no') {
        cmp = a.rfi_no.localeCompare(b.rfi_no) || a.revision - b.revision;
      } else if (sortField === 'layer') {
        cmp = a.layer_name.localeCompare(b.layer_name);
      } else if (sortField === 'start_m') {
        cmp = a.start_m - b.start_m;
      } else if (sortField === 'length') {
        cmp = a.end_m - a.start_m - (b.end_m - b.start_m);
      } else if (sortField === 'status') {
        cmp = a.status.localeCompare(b.status);
      } else {
        const ta = new Date(a.submitted_at ?? a.created_at).getTime();
        const tb = new Date(b.submitted_at ?? b.created_at).getTime();
        cmp = ta - tb;
      }
      return sortDir === 'asc' ? cmp : -cmp;
    });

    return list;
  }, [rfisQuery.data, savedView, engineerFilter, fromDate, toDate, sortField, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAndSorted.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const pagedRfis = filteredAndSorted.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const toggleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) return <ArrowUpDown className="w-3 h-3 opacity-40 inline ml-1" />;
    return sortDir === 'asc' ? (
      <ArrowUp className="w-3 h-3 text-accent-fg inline ml-1" />
    ) : (
      <ArrowDown className="w-3 h-3 text-accent-fg inline ml-1" />
    );
  };

  const resetFilters = () => {
    setPkgFilter('');
    setLayerFilter('');
    setStatusFilter('');
    setEngineerFilter('');
    setFromDate('');
    setToDate('');
    setSavedView('all');
    setPage(1);
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold text-ink-primary">
            {user?.role === 'ENGINEER'
              ? 'RFI Register & Queue'
              : user?.role === 'CONTRACTOR'
                ? 'My RFI Register'
                : 'RFI Register'}
          </h1>
          <p className="text-[13px] text-ink-secondary">
            Latest revision per RFI number · {filteredAndSorted.length} records
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              const params = new URLSearchParams();
              if (pkgFilter) params.set('package', pkgFilter);
              if (layerFilter) params.set('layer', layerFilter);
              if (statusFilter) params.set('status', statusFilter);
              const qs = params.toString();
              const base = import.meta.env.VITE_API_URL || 'http://localhost:4000/api/v1';
              const res = await fetch(`${base}/rfis/export/excel${qs ? `?${qs}` : ''}`, {
                headers: { Authorization: `Bearer ${getToken() ?? ''}` },
              });
              if (!res.ok) return;
              const blob = await res.blob();
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = 'rfi-register.xlsx';
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-ink-primary text-[13px] font-medium"
          >
            <Download className="w-4 h-4" />
            <span>Export Excel</span>
          </button>
          {(user?.role === 'CONTRACTOR' || user?.role === 'ADMIN') && (
            <Link
              to="/rfis/new"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-sm bg-accent hover:bg-accent-hover text-accent-text text-[13px] font-semibold transition-colors"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>Raise RFI</span>
            </Link>
          )}
        </div>
      </div>

      {/* Saved Views + Compact Filters */}
      <div className="bg-surface border border-line-subtle rounded-md p-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Saved views">
            {(
              [
                { id: 'all', label: 'All RFIs' },
                { id: 'my_open', label: 'My open' },
                { id: 'overdue', label: 'Overdue (>48 h)' },
                { id: 'returned', label: 'Returned to me' },
              ] as { id: SavedView; label: string }[]
            ).map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  setSavedView(v.id);
                  setPage(1);
                }}
                className={`px-2.5 py-1 rounded-sm text-[12px] font-medium border transition-colors ${
                  savedView === v.id
                    ? 'bg-accent-subtle border-accent text-ink-primary font-semibold'
                    : 'bg-elevated border-line-subtle text-ink-secondary hover:bg-muted'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-sm text-[12px] text-ink-muted hover:text-ink-primary hover:bg-muted"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
          <select
            aria-label="Filter by package"
            value={pkgFilter}
            onChange={(e) => {
              setPkgFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-sm border border-line-strong bg-elevated px-2.5 py-1.5 text-[12px] text-ink-primary"
          >
            <option value="">All Packages</option>
            {packagesQuery.data?.packages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by layer"
            value={layerFilter}
            onChange={(e) => {
              setLayerFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-sm border border-line-strong bg-elevated px-2.5 py-1.5 text-[12px] text-ink-primary"
          >
            <option value="">All Layers</option>
            {layersQuery.data?.layers.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-sm border border-line-strong bg-elevated px-2.5 py-1.5 text-[12px] text-ink-primary"
          >
            <option value="">All Statuses</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s === 'REJECTED' ? 'RETURNED' : s.replace(/_/g, ' ')}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by engineer"
            value={engineerFilter}
            onChange={(e) => {
              setEngineerFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-sm border border-line-strong bg-elevated px-2.5 py-1.5 text-[12px] text-ink-primary"
          >
            <option value="">All Engineers</option>
            {engineers.map((eng) => (
              <option key={eng} value={eng}>
                {eng}
              </option>
            ))}
          </select>

          <input
            type="date"
            aria-label="From date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
            className="rounded-sm border border-line-strong bg-elevated px-2.5 py-1.5 text-[12px] font-mono text-ink-primary"
          />

          <input
            type="date"
            aria-label="To date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
            className="rounded-sm border border-line-strong bg-elevated px-2.5 py-1.5 text-[12px] font-mono text-ink-primary"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-surface border border-line-subtle rounded-md overflow-hidden">
        {rfisQuery.isLoading ? (
          <div className="p-4 space-y-2" aria-label="Loading RFIs">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div key={idx} className="h-9 rounded-sm bg-muted animate-pulse" />
            ))}
          </div>
        ) : rfisQuery.isError ? (
          <div className="p-6 text-[13px] text-[var(--status-rejected-fg)]">
            Failed to load RFIs: {(rfisQuery.error as Error).message}
          </div>
        ) : pagedRfis.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <div className="text-[14px] font-medium text-ink-primary">
              No RFIs match the active filters
            </div>
            <p className="text-[13px] text-ink-muted">
              Clear your filters or raise a new RFI for an approved lower-layer stretch.
            </p>
            <div className="pt-1 flex justify-center gap-2">
              <button
                type="button"
                onClick={resetFilters}
                className="px-3 py-1.5 rounded-sm border border-line-strong bg-elevated text-[12px] font-medium text-ink-primary hover:bg-muted"
              >
                Clear filters
              </button>
              {user?.role === 'CONTRACTOR' && (
                <Link
                  to="/rfis/new"
                  className="px-3 py-1.5 rounded-sm bg-accent text-accent-text text-[12px] font-semibold"
                >
                  Raise RFI
                </Link>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="cr-table">
              <thead>
                <tr>
                  <th>
                    <button type="button" onClick={() => toggleSort('rfi_no')} className="uppercase">
                      RFI No <SortIcon field="rfi_no" />
                    </button>
                  </th>
                  <th>
                    <button type="button" onClick={() => toggleSort('layer')} className="uppercase">
                      Layer <SortIcon field="layer" />
                    </button>
                  </th>
                  <th>
                    <button type="button" onClick={() => toggleSort('start_m')} className="uppercase">
                      Chainage <SortIcon field="start_m" />
                    </button>
                  </th>
                  <th>Location (20 km)</th>
                  <th className="!text-right">
                    <button type="button" onClick={() => toggleSort('length')} className="uppercase">
                      Length <SortIcon field="length" />
                    </button>
                  </th>
                  <th>
                    <button type="button" onClick={() => toggleSort('status')} className="uppercase">
                      Status <SortIcon field="status" />
                    </button>
                  </th>
                  <th>Engineer</th>
                  <th>
                    <button
                      type="button"
                      onClick={() => toggleSort('submitted_at')}
                      className="uppercase"
                    >
                      Submitted <SortIcon field="submitted_at" />
                    </button>
                  </th>
                  <th className="!text-right">Age</th>
                </tr>
              </thead>
              <tbody>
                {pagedRfis.map((rfi) => {
                  const ageH = getAgeHours(rfi);
                  const overdue = isOverdue(rfi);
                  const lengthM = rfi.end_m - rfi.start_m;
                  return (
                    <tr key={rfi.id}>
                      <td className="whitespace-nowrap">
                        <Link
                          to={`/rfis/${rfi.id}`}
                          className="font-mono-num font-semibold text-ink-primary hover:text-accent-fg hover:underline"
                        >
                          {formatRfiNo(rfi.rfi_no, rfi.revision)}
                        </Link>
                        <span className="ml-1.5 text-[11px] font-mono text-ink-muted">
                          {rfi.package_code}
                        </span>
                      </td>
                      <td className="font-medium text-ink-primary whitespace-nowrap">
                        {rfi.layer_name}
                      </td>
                      <td className="font-mono-num text-[12px] text-ink-secondary whitespace-nowrap">
                        {formatRange(rfi.start_m, rfi.end_m)}
                      </td>
                      <td>
                        <LocationMiniBar
                          startM={rfi.start_m}
                          endM={rfi.end_m}
                          status={rfi.status}
                        />
                      </td>
                      <td className="text-right font-mono-num text-[12px] text-ink-secondary whitespace-nowrap">
                        {lengthM} m
                      </td>
                      <td>
                        <StatusBadge status={rfi.status} />
                      </td>
                      <td className="text-ink-secondary whitespace-nowrap">
                        {rfi.engineer_name ?? '—'}
                      </td>
                      <td className="font-mono-num text-[12px] text-ink-muted whitespace-nowrap">
                        {formatIST(rfi.submitted_at)}
                      </td>
                      <td className="text-right font-mono-num text-[12px] whitespace-nowrap">
                        {ageH === null ? (
                          <span className="text-ink-muted">—</span>
                        ) : overdue ? (
                          <span className="px-1.5 py-0.5 rounded-sm bg-[var(--status-rejected-bg)] text-[var(--status-rejected-fg)] font-semibold">
                            {Math.floor(ageH)}h · OVERDUE
                          </span>
                        ) : (
                          <span className="text-ink-secondary">{Math.floor(ageH)}h</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {filteredAndSorted.length > pageSize && (
          <div className="px-4 py-2.5 border-t border-line-subtle bg-elevated flex items-center justify-between text-[12px] text-ink-secondary">
            <span>
              Page {currentPage} of {totalPages} ({filteredAndSorted.length} total)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={currentPage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-2.5 py-1 rounded-sm border border-line-strong bg-surface disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={currentPage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-2.5 py-1 rounded-sm border border-line-strong bg-surface disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
