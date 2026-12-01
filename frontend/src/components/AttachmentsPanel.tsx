import React, { useEffect, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileText, Paperclip, Upload, X } from 'lucide-react';
import { apiFetch, getToken } from '../lib/api';
import { useAppState } from '../lib/appState';
import { formatIST } from '../lib/chainage';

interface AttachmentItem {
  id: number;
  rfi_id: number;
  uploader_name: string;
  stage: string;
  original_name: string;
  mime_type: string;
  size_bytes: number;
  thumb_key: string | null;
  created_at: string;
}

function AuthThumb({ attId, alt, isThumb }: { attId: number; alt: string; isThumb?: boolean }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    const base = import.meta.env.VITE_API_URL || 'http://localhost:4000/api/v1';
    fetch(`${base}/attachments/${attId}/file${isThumb ? '?thumb=1' : ''}`, {
      headers: { Authorization: `Bearer ${getToken() ?? ''}` },
    })
      .then((r) => (r.ok ? r.blob() : null))
      .then((blob) => {
        if (active && blob) {
          objUrl = URL.createObjectURL(blob);
          setSrc(objUrl);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [attId, isThumb]);

  if (!src) return <div className="w-full h-full bg-muted animate-pulse" />;
  return <img src={src} alt={alt} className="w-full h-full object-cover" />;
}

export function AttachmentsPanel({
  rfiId,
  canUpload,
  stage,
}: {
  rfiId: number;
  canUpload: boolean;
  stage: 'SUBMISSION' | 'INSPECTION';
}) {
  const queryClient = useQueryClient();
  const { pushToast } = useAppState();
  const [uploading, setUploading] = useState(false);
  const [lightboxAtt, setLightboxAtt] = useState<AttachmentItem | null>(null);

  const attQuery = useQuery({
    queryKey: ['attachments', rfiId],
    queryFn: () => apiFetch<{ attachments: AttachmentItem[] }>(`/rfis/${rfiId}/attachments`),
  });

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('stage', stage);
      const base = import.meta.env.VITE_API_URL || 'http://localhost:4000/api/v1';
      const res = await fetch(`${base}/rfis/${rfiId}/attachments`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${getToken() ?? ''}` },
        body: form,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error?.message || 'Upload failed');
      }
      await queryClient.invalidateQueries({ queryKey: ['attachments', rfiId] });
      pushToast('success', `Uploaded ${file.name}`);
    } catch (err) {
      pushToast('error', (err as Error).message);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const downloadPdf = async (att: AttachmentItem) => {
    const base = import.meta.env.VITE_API_URL || 'http://localhost:4000/api/v1';
    const res = await fetch(`${base}/attachments/${att.id}/file`, {
      headers: { Authorization: `Bearer ${getToken() ?? ''}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = att.original_name;
    a.click();
    URL.revokeObjectURL(url);
  };

  const list = attQuery.data?.attachments ?? [];

  return (
    <div className="bg-surface border border-line-subtle rounded-md p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-ink-primary">
          <Paperclip className="w-4 h-4 text-ink-muted" />
          <span>Site Photos &amp; Attachments ({list.length})</span>
        </div>
        {canUpload && (
          <label className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm border border-line-strong bg-elevated hover:bg-muted text-[12px] font-medium text-ink-primary cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            <span>{uploading ? 'Uploading...' : 'Attach Photo / PDF'}</span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              disabled={uploading}
              onChange={(e) => void handleFileChange(e)}
              className="sr-only"
            />
          </label>
        )}
      </div>

      {list.length === 0 ? (
        <div className="text-[12px] text-ink-muted">No attachments uploaded yet.</div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          {list.map((att) => {
            const isImg = att.mime_type.startsWith('image/');
            return (
              <div
                key={att.id}
                className="rounded-sm border border-line-subtle bg-elevated overflow-hidden flex flex-col"
              >
                {isImg ? (
                  <button
                    type="button"
                    onClick={() => setLightboxAtt(att)}
                    className="h-24 w-full overflow-hidden hover:opacity-90"
                  >
                    <AuthThumb attId={att.id} alt={att.original_name} isThumb />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void downloadPdf(att)}
                    className="h-24 w-full flex flex-col items-center justify-center gap-1 bg-muted hover:bg-hover text-ink-secondary"
                  >
                    <FileText className="w-6 h-6" />
                    <span className="text-[10px] font-mono">PDF</span>
                  </button>
                )}
                <div className="p-2 text-[11px] space-y-0.5">
                  <div className="font-medium text-ink-primary truncate" title={att.original_name}>
                    {att.original_name}
                  </div>
                  <div className="text-ink-muted font-mono truncate">
                    {att.stage} · {Math.round(att.size_bytes / 1024)} KB
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Lightbox Dialog */}
      <Dialog.Root open={Boolean(lightboxAtt)} onOpenChange={(o) => !o && setLightboxAtt(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-black/75" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed left-1/2 top-1/2 z-50 w-[92vw] max-w-[820px] -translate-x-1/2 -translate-y-1/2 rounded-md border border-line-strong bg-elevated p-4 shadow-[var(--shadow-overlay)] space-y-3"
          >
            <div className="flex items-center justify-between">
              <Dialog.Title className="text-[14px] font-semibold text-ink-primary">
                {lightboxAtt?.original_name}
              </Dialog.Title>
              <Dialog.Close asChild>
                <button type="button" aria-label="Close lightbox" className="p-1 text-ink-muted hover:text-ink-primary">
                  <X className="w-4 h-4" />
                </button>
              </Dialog.Close>
            </div>
            {lightboxAtt && (
              <>
                <div className="max-h-[68vh] overflow-hidden rounded-sm bg-black flex items-center justify-center">
                  <AuthThumb attId={lightboxAtt.id} alt={lightboxAtt.original_name} />
                </div>
                <div className="text-[12px] font-mono text-ink-muted">
                  Uploaded by {lightboxAtt.uploader_name} · {lightboxAtt.stage} ·{' '}
                  {formatIST(lightboxAtt.created_at)}
                </div>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}

