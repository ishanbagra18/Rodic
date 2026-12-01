import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { MiniStrip } from '../components/MiniStrip';
import { ApiError, apiFetch } from '../lib/api';
import { formatChainage, parseChainage } from '../lib/chainage';
import { LayerItem, PackageItem } from './RfiListPage';

interface LayerErrorDetails {
  missing?: { startM: number; endM: number }[];
  requiredLayer?: { name: string };
}

export function NewRfiPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const packagesQuery = useQuery({
    queryKey: ['packages'],
    queryFn: () => apiFetch<{ packages: PackageItem[] }>('/packages'),
  });
  const layersQuery = useQuery({
    queryKey: ['layers'],
    queryFn: () => apiFetch<{ layers: LayerItem[] }>('/layers'),
  });

  const [packageId, setPackageId] = useState<number | ''>('');
  const [layerId, setLayerId] = useState<number | ''>('');
  const [fromStr, setFromStr] = useState('10+000');
  const [toStr, setToStr] = useState('10+500');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<LayerErrorDetails | null>(null);
  const [parsedRange, setParsedRange] = useState<{ startM: number; endM: number } | null>(null);

  useEffect(() => {
    if (packagesQuery.data?.packages.length && packageId === '') {
      setPackageId(packagesQuery.data.packages[0].id);
    }
  }, [packagesQuery.data, packageId]);

  useEffect(() => {
    if (layersQuery.data?.layers.length && layerId === '') {
      setLayerId(layersQuery.data.layers[0].id);
    }
  }, [layersQuery.data, layerId]);

  const handleSave = async (andSubmit: boolean) => {
    setErrorMsg(null);
    setErrorDetails(null);

    let startM: number;
    let endM: number;
    try {
      startM = parseChainage(fromStr);
      endM = parseChainage(toStr);
      if (startM >= endM) {
        throw new Error('Start chainage must be less than end chainage');
      }
      setParsedRange({ startM, endM });
    } catch (e) {
      setErrorMsg((e as Error).message);
      return;
    }

    if (!packageId || !layerId) {
      setErrorMsg('Please select a package and layer');
      return;
    }

    setSubmitting(true);
    try {
      const created = await apiFetch<{ rfi: { id: number; version: number } }>('/rfis', {
        method: 'POST',
        body: JSON.stringify({
          packageId: Number(packageId),
          layerId: Number(layerId),
          startM,
          endM,
          description,
        }),
      });

      if (andSubmit) {
        try {
          await apiFetch(`/rfis/${created.rfi.id}/submit`, {
            method: 'POST',
            body: JSON.stringify({ version: created.rfi.version }),
          });
        } catch (submitErr) {
          await queryClient.invalidateQueries({ queryKey: ['rfis'] });
          if (submitErr instanceof ApiError) {
            setErrorMsg(submitErr.message);
            setErrorDetails((submitErr.details as LayerErrorDetails) ?? null);
            return;
          }
          throw submitErr;
        }
      }

      await queryClient.invalidateQueries({ queryKey: ['rfis'] });
      navigate(`/rfis/${created.rfi.id}`);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Failed to create RFI');
    } finally {
      setSubmitting(false);
    }
  };

  const onSubmitForm = (e: React.FormEvent) => {
    e.preventDefault();
    void handleSave(true);
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">New Request for Inspection (RFI)</h1>
        <p className="text-sm text-slate-500">
          Enter chainage in km+m format (e.g. 10+000 to 10+500).
        </p>
      </div>

      {errorMsg && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800">
          <div className="font-semibold text-sm">{errorMsg}</div>
          {errorDetails?.missing && errorDetails.missing.length > 0 && (
            <>
              <ul className="mt-2 list-disc list-inside text-xs space-y-0.5">
                {errorDetails.missing.map((m, i) => (
                  <li key={i}>
                    {formatChainage(m.startM)} to {formatChainage(m.endM)}
                  </li>
                ))}
              </ul>
              {parsedRange && (
                <MiniStrip
                  startM={parsedRange.startM}
                  endM={parsedRange.endM}
                  missing={errorDetails.missing}
                  requiredLayerName={errorDetails.requiredLayer?.name}
                />
              )}
            </>
          )}
        </div>
      )}

      <form
        onSubmit={onSubmitForm}
        className="bg-white rounded-xl border border-slate-200 p-6 space-y-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Package</label>
            <select
              value={packageId}
              onChange={(e) => setPackageId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              required
            >
              {packagesQuery.data?.packages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">Layer</label>
            <select
              value={layerId}
              onChange={(e) => setLayerId(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              required
            >
              {layersQuery.data?.layers.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.seq}. {l.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              From Chainage (km+m)
            </label>
            <input
              type="text"
              value={fromStr}
              onChange={(e) => setFromStr(e.target.value)}
              placeholder="10+000"
              pattern="\d+\+\d{3}"
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700 mb-1">
              To Chainage (km+m)
            </label>
            <input
              type="text"
              value={toStr}
              onChange={(e) => setToStr(e.target.value)}
              placeholder="10+500"
              pattern="\d+\+\d{3}"
              required
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Description</label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
            minLength={3}
            placeholder="Describe the work ready for inspection (e.g. WMM laying & compaction)"
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="flex flex-wrap justify-end gap-3 pt-2">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSave(false)}
            className="px-4 py-2 rounded-lg border border-slate-300 hover:bg-slate-50 text-sm font-medium text-slate-700 disabled:opacity-50"
          >
            Save as Draft
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium disabled:opacity-50"
          >
            {submitting ? 'Submitting...' : 'Save & Submit'}
          </button>
        </div>
      </form>
    </div>
  );
}
