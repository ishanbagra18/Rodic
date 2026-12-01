import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { StatusBadge } from '../components/StatusBadge';
import { apiFetch } from '../lib/api';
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

export function RfiListPage() {
  const { user } = useAuth();
  const [pkgFilter, setPkgFilter] = useState('');
  const [layerFilter, setLayerFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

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

  const isOverdue = (rfi: RfiItem) => {
    if (!rfi.submitted_at) return false;
    if (rfi.status !== 'SUBMITTED' && rfi.status !== 'SCHEDULED') return false;
    const hours = (Date.now() - new Date(rfi.submitted_at).getTime()) / (1000 * 60 * 60);
    return hours > 48;
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            {user?.role === 'ENGINEER'
              ? 'Inspection Queue'
              : user?.role === 'CONTRACTOR'
                ? 'My RFIs'
                : 'All RFIs'}
          </h1>
          <p className="text-sm text-slate-500">
            {user?.role === 'ENGINEER'
              ? 'Assigned packages, oldest submitted first.'
              : 'Latest revision per RFI number.'}
          </p>
        </div>
        {user?.role === 'CONTRACTOR' && (
          <Link
            to="/rfis/new"
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium"
          >
            + New RFI
          </Link>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <select
          value={pkgFilter}
          onChange={(e) => setPkgFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">All Packages</option>
          {packagesQuery.data?.packages.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code}
            </option>
          ))}
        </select>

        <select
          value={layerFilter}
          onChange={(e) => setLayerFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">All Layers</option>
          {layersQuery.data?.layers.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
        >
          <option value="">All Statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        {rfisQuery.isLoading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading RFIs...</div>
        ) : rfisQuery.isError ? (
          <div className="p-6 text-center text-sm text-rose-600">
            Failed to load RFIs: {(rfisQuery.error as Error).message}
          </div>
        ) : rfisQuery.data?.rfis.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No RFIs match the selected filters.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">RFI No</th>
                  <th className="px-4 py-3">Package</th>
                  <th className="px-4 py-3">Layer</th>
                  <th className="px-4 py-3">Chainage</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Submitted (IST)</th>
                  <th className="px-4 py-3">Engineer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {rfisQuery.data?.rfis.map((rfi) => (
                  <tr key={rfi.id} className="hover:bg-slate-50">
                    <td className="px-4 py-3 font-medium">
                      <Link
                        to={`/rfis/${rfi.id}`}
                        className="text-slate-900 hover:underline font-semibold"
                      >
                        {formatRfiNo(rfi.rfi_no, rfi.revision)}
                      </Link>
                      {isOverdue(rfi) && (
                        <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-rose-100 text-rose-800">
                          Overdue &gt;48h
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-700">{rfi.package_code}</td>
                    <td className="px-4 py-3 text-slate-700">{rfi.layer_name}</td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">
                      {formatRange(rfi.start_m, rfi.end_m)}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={rfi.status} />
                    </td>
                    <td className="px-4 py-3 text-slate-600 text-xs">
                      {formatIST(rfi.submitted_at)}
                    </td>
                    <td className="px-4 py-3 text-slate-600">{rfi.engineer_name ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
