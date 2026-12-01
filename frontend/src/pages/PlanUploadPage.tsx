import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch } from '../lib/api';
import { LayerItem, PackageItem } from './RfiListPage';

const TEMPLATE_CSV = `month,layer,planned_km
2026-09,Embankment,2.5
2026-09,Subgrade,1.5
2026-10,GSB,1.5
2026-10,WMM,1.0`;

export function PlanUploadPage() {
  const queryClient = useQueryClient();
  const packagesQuery = useQuery({
    queryKey: ['packages'],
    queryFn: () => apiFetch<{ packages: PackageItem[] }>('/packages'),
  });
  const layersQuery = useQuery({
    queryKey: ['layers'],
    queryFn: () => apiFetch<{ layers: LayerItem[] }>('/layers'),
  });

  const [pkgId, setPkgId] = useState<number | ''>('');
  const [csv, setCsv] = useState(TEMPLATE_CSV);
  const [serverErrors, setServerErrors] = useState<{ row: number; message: string }[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (packagesQuery.data?.packages.length && pkgId === '') {
      setPkgId(packagesQuery.data.packages[0].id);
    }
  }, [packagesQuery.data, pkgId]);

  const downloadTemplate = () => {
    const blob = new Blob([TEMPLATE_CSV], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'monthly_plan_template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCsv(String(reader.result ?? ''));
    reader.readAsText(file);
  };

  // Client-side preview
  const layerNames = new Set(
    (layersQuery.data?.layers ?? []).map((l) => l.name.toLowerCase()),
  );
  const previewRows = csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(1)
    .map((line, idx) => {
      const cols = line.split(',').map((c) => c.trim());
      const [month, layer, km] = cols;
      let err: string | null = null;
      if (cols.length !== 3) err = 'Expected 3 columns';
      else if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) err = 'Invalid month (YYYY-MM)';
      else if (layerNames.size > 0 && !layerNames.has(layer.toLowerCase())) err = 'Unknown layer';
      else if (!Number.isFinite(Number(km)) || Number(km) < 0) err = 'Invalid km';
      return { row: idx + 2, month: month ?? '', layer: layer ?? '', km: km ?? '', err };
    });

  const handleUpload = async () => {
    if (!pkgId) return;
    setErrorMsg(null);
    setServerErrors([]);
    setSuccessMsg(null);
    setSaving(true);
    try {
      const res = await apiFetch<{ saved: number }>(`/packages/${pkgId}/plans`, {
        method: 'POST',
        body: JSON.stringify({ csv }),
      });
      setSuccessMsg(`Saved ${res.saved} monthly plan rows.`);
      await queryClient.invalidateQueries({ queryKey: ['plan-vs-actual', pkgId] });
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
        const det = err.details as { errors?: { row: number; message: string }[] } | undefined;
        if (det?.errors) setServerErrors(det.errors);
      } else {
        setErrorMsg('Upload failed');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Upload Monthly Plans</h1>
          <p className="text-sm text-slate-500">
            CSV format: <code className="bg-slate-100 px-1 rounded">month,layer,planned_km</code>.
            Re-uploading a month updates that month&apos;s target.
          </p>
        </div>
        <button
          type="button"
          onClick={downloadTemplate}
          className="px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium"
        >
          Download CSV Template
        </button>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-6 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Package</label>
            <select
              value={pkgId}
              onChange={(e) => setPkgId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              {packagesQuery.data?.packages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              Choose CSV File (optional)
            </label>
            <input type="file" accept=".csv,text/csv" onChange={handleFile} className="text-sm" />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">CSV Content</label>
          <textarea
            rows={7}
            value={csv}
            onChange={(e) => setCsv(e.target.value)}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs font-mono"
          />
        </div>

        {errorMsg && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-sm">
            <div className="font-semibold">{errorMsg}</div>
            {serverErrors.length > 0 && (
              <ul className="mt-1 list-disc list-inside text-xs">
                {serverErrors.map((e, i) => (
                  <li key={i}>
                    Row {e.row}: {e.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {successMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm">
            {successMsg}
          </div>
        )}

        {/* Preview */}
        <div>
          <h3 className="text-sm font-semibold text-slate-800 mb-2">Preview</h3>
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-500 uppercase">
                <tr>
                  <th className="px-3 py-2">Row</th>
                  <th className="px-3 py-2">Month</th>
                  <th className="px-3 py-2">Layer</th>
                  <th className="px-3 py-2">Planned km</th>
                  <th className="px-3 py-2">Validation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {previewRows.map((r) => (
                  <tr key={r.row} className={r.err ? 'bg-rose-50' : ''}>
                    <td className="px-3 py-1.5">{r.row}</td>
                    <td className="px-3 py-1.5 font-mono">{r.month}</td>
                    <td className="px-3 py-1.5">{r.layer}</td>
                    <td className="px-3 py-1.5">{r.km}</td>
                    <td className="px-3 py-1.5">
                      {r.err ? (
                        <span className="text-rose-700 font-medium">{r.err}</span>
                      ) : (
                        <span className="text-emerald-700">OK</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleUpload()}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Plans'}
          </button>
        </div>
      </div>
    </div>
  );
}
