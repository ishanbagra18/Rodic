import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch, getToken } from '../lib/api';
import { formatIST, formatRange } from '../lib/chainage';
import { LayerItem, PackageItem } from './RfiListPage';

interface UserRow {
  id: number;
  name: string;
  email: string;
  role: 'CONTRACTOR' | 'ENGINEER' | 'PM' | 'ADMIN';
  company_id: number | null;
  company_name: string | null;
  active: boolean;
}

interface CompanyRow {
  id: number;
  name: string;
}

export function AdminPage() {
  const queryClient = useQueryClient();
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const usersQuery = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => apiFetch<{ users: UserRow[]; companies: CompanyRow[] }>('/users'),
  });
  const packagesQuery = useQuery({
    queryKey: ['packages'],
    queryFn: () => apiFetch<{ packages: PackageItem[] }>('/packages'),
  });
  const layersQuery = useQuery({
    queryKey: ['layers'],
    queryFn: () => apiFetch<{ layers: LayerItem[] }>('/layers'),
  });
  const curingQuery = useQuery({
    queryKey: ['curing-times'],
    queryFn: () =>
      apiFetch<{ curingTimes: { layerId: number; layerName: string; seq: number; hours: number }[] }>(
        '/layers/curing-times',
      ),
  });

  const [curingEdits, setCuringEdits] = useState<Record<number, number>>({});

  // New user form
  const [uName, setUName] = useState('');
  const [uEmail, setUEmail] = useState('');
  const [uPass, setUPass] = useState('password123');
  const [uRole, setURole] = useState<UserRow['role']>('ENGINEER');
  const [uCompId, setUCompId] = useState<string>('');

  // Assign engineers
  const [assignPkgId, setAssignPkgId] = useState<string>('');
  const [selectedEngIds, setSelectedEngIds] = useState<number[]>([]);
  const [targetClockIso, setTargetClockIso] = useState('');
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  // B7 Audit Log Viewer state
  const [auditUserId, setAuditUserId] = useState('');
  const [auditEntity, setAuditEntity] = useState('');
  const [auditRfiNo, setAuditRfiNo] = useState('');
  const [auditFrom, setAuditFrom] = useState('');
  const [auditTo, setAuditTo] = useState('');

  const auditQuery = useQuery({
    queryKey: ['admin-audit', auditUserId, auditEntity, auditRfiNo, auditFrom, auditTo],
    queryFn: () => {
      const params = new URLSearchParams();
      if (auditUserId) params.set('userId', auditUserId);
      if (auditEntity) params.set('entity', auditEntity);
      if (auditRfiNo) params.set('rfiNo', auditRfiNo);
      if (auditFrom) params.set('from', auditFrom);
      if (auditTo) params.set('to', auditTo);
      const qs = params.toString();
      return apiFetch<{
        entries: {
          id: string;
          actor_name: string | null;
          actor_role: string | null;
          entity: string;
          entity_id: number;
          action: string;
          old_value: Record<string, unknown> | null;
          new_value: Record<string, unknown> | null;
          at: string;
        }[];
      }>(`/audit${qs ? `?${qs}` : ''}`);
    },
  });

  const devClockQuery = useQuery({
    queryKey: ['dev-clock'],
    queryFn: () =>
      apiFetch<{ enabled: boolean; now: string; nowFormatted: string; isShifted: boolean }>(
        '/dev/clock',
      ),
  });

  const shiftClock = async (payload: { offsetHours?: number; targetIso?: string; reset?: boolean }) => {
    setMsg(null);
    setErrMsg(null);
    try {
      const res = await apiFetch<{ nowFormatted: string }>('/dev/clock', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      await queryClient.invalidateQueries({ queryKey: ['dev-clock'] });
      await queryClient.invalidateQueries({ queryKey: ['stuck'] });
      setMsg(`Server clock updated: ${res.nowFormatted}`);
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Failed to update clock');
    }
  };

  const handleResetDemo = async () => {
    setMsg(null);
    setErrMsg(null);
    try {
      await apiFetch('/dev/reset-demo', { method: 'POST' });
      setConfirmResetOpen(false);
      await queryClient.invalidateQueries();
      setMsg('Demo database reset to initial panel state');
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Failed to reset demo data');
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    setErrMsg(null);
    try {
      await apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify({
          name: uName,
          email: uEmail,
          password: uPass,
          role: uRole,
          companyId: uRole === 'CONTRACTOR' && uCompId ? Number(uCompId) : null,
        }),
      });
      setUName('');
      setUEmail('');
      setMsg('User created');
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Failed to create user');
    }
  };

  const toggleActive = async (u: UserRow) => {
    setMsg(null);
    setErrMsg(null);
    try {
      await apiFetch(`/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !u.active }),
      });
      await queryClient.invalidateQueries({ queryKey: ['admin-users'] });
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Failed to update user');
    }
  };

  const moveLayer = async (idx: number, dir: -1 | 1) => {
    const layers = [...(layersQuery.data?.layers ?? [])];
    const target = idx + dir;
    if (target < 0 || target >= layers.length) return;
    [layers[idx], layers[target]] = [layers[target], layers[idx]];
    const payload = layers.map((l, i) => ({ id: l.id, name: l.name, seq: i + 1 }));
    try {
      await apiFetch('/layers/order', {
        method: 'PUT',
        body: JSON.stringify({ layers: payload }),
      });
      setMsg('Layer order updated');
      await queryClient.invalidateQueries({ queryKey: ['layers'] });
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Failed to reorder layers');
    }
  };

  const handleAssignEngineers = async () => {
    if (!assignPkgId) return;
    setMsg(null);
    setErrMsg(null);
    try {
      await apiFetch(`/packages/${assignPkgId}/engineers`, {
        method: 'PUT',
        body: JSON.stringify({ engineerIds: selectedEngIds }),
      });
      setMsg('Package engineers updated');
    } catch (err) {
      setErrMsg(err instanceof ApiError ? err.message : 'Failed to assign engineers');
    }
  };

  const engineers = usersQuery.data?.users.filter((u) => u.role === 'ENGINEER') ?? [];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-slate-900">Administration</h1>

      {msg && (
        <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
          {msg}
        </div>
      )}
      {errMsg && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">
          {errMsg}
        </div>
      )}

      {/* Packages & Engineer Assignments */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Packages</h2>
          <div className="space-y-2 text-sm">
            {packagesQuery.data?.packages.map((p) => (
              <div key={p.id} className="p-3 rounded-lg border border-slate-200 flex justify-between">
                <div>
                  <div className="font-semibold text-slate-900">{p.code}</div>
                  <div className="text-xs text-slate-500">{p.name}</div>
                </div>
                <div className="font-mono text-xs text-slate-600">
                  {formatRange(p.start_m, p.end_m)}
                </div>
              </div>
            ))}
          </div>

          <div className="pt-3 border-t border-slate-200 space-y-2">
            <h3 className="text-sm font-medium text-slate-800">Assign Engineers to Package</h3>
            <select
              value={assignPkgId}
              onChange={(e) => setAssignPkgId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">Select package...</option>
              {packagesQuery.data?.packages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code}
                </option>
              ))}
            </select>
            <div className="flex flex-wrap gap-2">
              {engineers.map((eng) => {
                const checked = selectedEngIds.includes(eng.id);
                return (
                  <label
                    key={eng.id}
                    className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1.5 rounded border border-slate-200 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setSelectedEngIds((prev) =>
                          checked ? prev.filter((x) => x !== eng.id) : [...prev, eng.id],
                        )
                      }
                    />
                    {eng.name}
                  </label>
                );
              })}
            </div>
            <button
              type="button"
              disabled={!assignPkgId}
              onClick={() => void handleAssignEngineers()}
              className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium disabled:opacity-50"
            >
              Save Engineer Assignment
            </button>
          </div>
        </div>

        {/* Layer Order */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Layer Order (Bottom → Top)</h2>
          <div className="space-y-2">
            {layersQuery.data?.layers.map((l, idx) => (
              <div
                key={l.id}
                className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 text-sm"
              >
                <div>
                  <span className="text-xs font-mono text-slate-400 mr-2">#{l.seq}</span>
                  <span className="font-medium text-slate-900">{l.name}</span>
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => void moveLayer(idx, -1)}
                    className="px-2 py-1 text-xs rounded border border-slate-200 disabled:opacity-40"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    disabled={idx === (layersQuery.data?.layers.length ?? 0) - 1}
                    onClick={() => void moveLayer(idx, 1)}
                    className="px-2 py-1 text-xs rounded border border-slate-200 disabled:opacity-40"
                  >
                    ↓
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Curing Times (Variant A) */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Curing Times (Hours after approval before next layer)
            </h2>
            <p className="text-xs text-slate-500">
              Variant A: e.g. 24h after GSB, 72h after DBM.
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              setMsg(null);
              setErrMsg(null);
              const items = (curingQuery.data?.curingTimes ?? []).map((c) => ({
                layerId: c.layerId,
                hours: curingEdits[c.layerId] ?? c.hours,
              }));
              try {
                await apiFetch('/layers/curing-times', {
                  method: 'PUT',
                  body: JSON.stringify({ curingTimes: items }),
                });
                setMsg('Curing times updated');
                await queryClient.invalidateQueries({ queryKey: ['curing-times'] });
              } catch (err) {
                setErrMsg(err instanceof ApiError ? err.message : 'Failed to update curing times');
              }
            }}
            className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium"
          >
            Save Curing Times
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {curingQuery.data?.curingTimes.map((c) => (
            <div key={c.layerId} className="p-3 rounded-lg border border-slate-200">
              <div className="text-xs font-medium text-slate-700 mb-1">{c.layerName}</div>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={720}
                  value={curingEdits[c.layerId] ?? c.hours}
                  onChange={(e) =>
                    setCuringEdits((prev) => ({
                      ...prev,
                      [c.layerId]: Number(e.target.value),
                    }))
                  }
                  className="w-full rounded border border-slate-300 px-2 py-1 text-sm"
                />
                <span className="text-xs text-slate-500">h</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Users */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Users</h2>
        <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-5 gap-2">
          <input
            type="text"
            required
            placeholder="Name"
            value={uName}
            onChange={(e) => setUName(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
          <input
            type="email"
            required
            placeholder="Email"
            value={uEmail}
            onChange={(e) => setUEmail(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
          <input
            type="password"
            required
            placeholder="Password"
            value={uPass}
            onChange={(e) => setUPass(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
          <select
            value={uRole}
            onChange={(e) => setURole(e.target.value as UserRow['role'])}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
          >
            <option value="ENGINEER">ENGINEER</option>
            <option value="CONTRACTOR">CONTRACTOR</option>
            <option value="PM">PM</option>
            <option value="ADMIN">ADMIN</option>
          </select>
          <button
            type="submit"
            className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-sm font-medium"
          >
            Add User
          </button>
          {uRole === 'CONTRACTOR' && (
            <select
              value={uCompId}
              onChange={(e) => setUCompId(e.target.value)}
              className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-1.5 text-sm bg-white"
            >
              <option value="">Select contractor company...</option>
              {usersQuery.data?.companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Email</th>
                <th className="px-3 py-2">Role</th>
                <th className="px-3 py-2">Company</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {usersQuery.data?.users.map((u) => (
                <tr key={u.id}>
                  <td className="px-3 py-2 font-medium">{u.name}</td>
                  <td className="px-3 py-2 text-slate-600">{u.email}</td>
                  <td className="px-3 py-2">{u.role}</td>
                  <td className="px-3 py-2 text-slate-600">{u.company_name ?? '—'}</td>
                  <td className="px-3 py-2">
                    <span
                      className={`text-xs font-medium ${
                        u.active ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {u.active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => void toggleActive(u)}
                      className="text-xs text-slate-700 underline"
                    >
                      {u.active ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Dev Clock (B6) & Reset Demo Data (B11) */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {devClockQuery.data?.enabled && (
          <div className="bg-surface border border-line-subtle rounded-md p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[15px] font-semibold text-ink-primary">
                Dev Clock (Time Travel)
              </h2>
              <span className="font-mono text-[12px] text-ink-secondary">
                {devClockQuery.data.nowFormatted}
              </span>
            </div>
            <p className="text-[12px] text-ink-muted">
              Shifts server clock for curing-time (Variant A), 48h overdue, and 30-day stuck checks.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void shiftClock({ offsetHours: 24 })}
                className="px-2.5 py-1 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-[12px] font-mono"
              >
                +24h
              </button>
              <button
                type="button"
                onClick={() => void shiftClock({ offsetHours: 48 })}
                className="px-2.5 py-1 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-[12px] font-mono"
              >
                +48h
              </button>
              <button
                type="button"
                onClick={() => void shiftClock({ offsetHours: 72 })}
                className="px-2.5 py-1 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-[12px] font-mono"
              >
                +72h
              </button>
              <button
                type="button"
                onClick={() => void shiftClock({ offsetHours: 31 * 24 })}
                className="px-2.5 py-1 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-[12px] font-mono"
              >
                +31d
              </button>
              <button
                type="button"
                onClick={() => void shiftClock({ reset: true })}
                className="px-2.5 py-1 rounded-sm bg-accent text-accent-text text-[12px] font-semibold"
              >
                Reset to Real Time
              </button>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <input
                type="datetime-local"
                value={targetClockIso}
                onChange={(e) => setTargetClockIso(e.target.value)}
                className="rounded-sm border border-line-strong bg-elevated px-2.5 py-1 text-[12px] font-mono"
              />
              <button
                type="button"
                disabled={!targetClockIso}
                onClick={() =>
                  void shiftClock({ targetIso: new Date(targetClockIso).toISOString() })
                }
                className="px-3 py-1 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-[12px] font-medium disabled:opacity-40"
              >
                Set Exact Time
              </button>
            </div>
          </div>
        )}

        <div className="bg-surface border border-line-subtle rounded-md p-5 space-y-3">
          <h2 className="text-[15px] font-semibold text-ink-primary">Demo Data Reset</h2>
          <p className="text-[12px] text-ink-muted">
            Wipes all RFIs, approvals, plans, and audit entries and re-seeds the exact panel
            starting state.
          </p>
          {!confirmResetOpen ? (
            <button
              type="button"
              onClick={() => setConfirmResetOpen(true)}
              className="px-3.5 py-1.5 rounded-sm bg-[var(--status-rejected-fill)] text-white text-[13px] font-semibold"
            >
              Reset Demo Data
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void handleResetDemo()}
                className="px-3.5 py-1.5 rounded-sm bg-[var(--status-rejected-fill)] text-white text-[13px] font-semibold"
              >
                Confirm Wipe &amp; Re-seed
              </button>
              <button
                type="button"
                onClick={() => setConfirmResetOpen(false)}
                className="px-3 py-1.5 rounded-sm border border-line-strong text-[13px] text-ink-secondary"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* B7: Immutable Audit Log Viewer */}
      <div className="bg-surface border border-line-subtle rounded-md p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-ink-primary">
              Immutable Audit Log Viewer
            </h2>
            <p className="text-[12px] text-ink-muted">
              Read-only trail of all RFI, plan, and system mutations.
            </p>
          </div>
          <button
            type="button"
            onClick={async () => {
              const params = new URLSearchParams({ format: 'csv' });
              if (auditUserId) params.set('userId', auditUserId);
              if (auditEntity) params.set('entity', auditEntity);
              if (auditRfiNo) params.set('rfiNo', auditRfiNo);
              if (auditFrom) params.set('from', auditFrom);
              if (auditTo) params.set('to', auditTo);
              const base = import.meta.env.VITE_API_URL || 'http://localhost:4000/api/v1';
              const res = await fetch(`${base}/audit?${params.toString()}`, {
                headers: { Authorization: `Bearer ${getToken() ?? ''}` },
              });
              if (!res.ok) return;
              const blob = await res.blob();
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = 'audit-log.csv';
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="px-3 py-1.5 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-[12px] font-medium text-ink-primary"
          >
            Export Audit CSV
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <select
            value={auditUserId}
            onChange={(e) => setAuditUserId(e.target.value)}
            className="rounded-sm border border-line-strong bg-elevated px-2.5 py-1.5 text-[12px]"
          >
            <option value="">All Users</option>
            {usersQuery.data?.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <select
            value={auditEntity}
            onChange={(e) => setAuditEntity(e.target.value)}
            className="rounded-sm border border-line-strong bg-elevated px-2.5 py-1.5 text-[12px]"
          >
            <option value="">All Entities</option>
            <option value="rfi">rfi</option>
            <option value="monthly_plan">monthly_plan</option>
            <option value="curing_time">curing_time</option>
            <option value="user">user</option>
          </select>
          <input
            type="text"
            value={auditRfiNo}
            onChange={(e) => setAuditRfiNo(e.target.value)}
            placeholder="RFI No (e.g. PKG1-WMM)"
            className="rounded-sm border border-line-strong bg-elevated px-2.5 py-1.5 text-[12px] font-mono"
          />
          <input
            type="date"
            value={auditFrom}
            onChange={(e) => setAuditFrom(e.target.value)}
            className="rounded-sm border border-line-strong bg-elevated px-2.5 py-1.5 text-[12px] font-mono"
          />
          <input
            type="date"
            value={auditTo}
            onChange={(e) => setAuditTo(e.target.value)}
            className="rounded-sm border border-line-strong bg-elevated px-2.5 py-1.5 text-[12px] font-mono"
          />
        </div>

        <div className="overflow-x-auto max-h-[360px] overflow-y-auto border border-line-subtle rounded-sm">
          <table className="cr-table">
            <thead>
              <tr>
                <th>Time (IST)</th>
                <th>Actor</th>
                <th>Entity</th>
                <th>Action</th>
                <th>Old → New</th>
              </tr>
            </thead>
            <tbody>
              {(auditQuery.data?.entries ?? []).map((e) => (
                <tr key={e.id}>
                  <td className="font-mono-num text-[11px] text-ink-muted whitespace-nowrap">
                    {formatIST(e.at)}
                  </td>
                  <td className="text-[12px]">
                    {e.actor_name ?? 'System'}{' '}
                    {e.actor_role && (
                      <span className="text-[10px] font-mono text-ink-muted">({e.actor_role})</span>
                    )}
                  </td>
                  <td className="font-mono text-[11px]">
                    {e.entity}#{e.entity_id}
                  </td>
                  <td className="font-mono font-semibold text-[11px]">{e.action}</td>
                  <td className="font-mono text-[11px] text-ink-secondary max-w-[360px] truncate">
                    {e.old_value ? JSON.stringify(e.old_value) : '—'} →{' '}
                    {e.new_value ? JSON.stringify(e.new_value) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
