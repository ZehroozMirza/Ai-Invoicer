import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  CheckCircle2,
  FileText,
  FileUp,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api, formatMoney } from '../api';
import type { HealthStatus, InvoiceRecord } from '../types';

interface UploadViewProps {
  health: HealthStatus | null;
  authenticated: boolean;
  onRequireAuth: () => void;
  onInvoicesAdded: () => Promise<void>;
  onOpenInvoice: (id: string) => void;
  onToast: (msg: string) => void;
}

interface QueuedFile {
  id: string;
  file: File;
  previewUrl: string | null;
}

export function UploadView({
  health,
  authenticated,
  onRequireAuth,
  onInvoicesAdded,
  onOpenInvoice,
  onToast,
}: UploadViewProps) {
  const n8nEnabled = Boolean(health?.n8n_enabled);
  const [queued, setQueued] = useState<QueuedFile[]>([]);
  const queuedRef = useRef<QueuedFile[]>([]);
  queuedRef.current = queued;
  const [engine, setEngine] = useState<'auto' | 'n8n' | 'gemini'>('gemini');
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [results, setResults] = useState<
    Array<{
      name: string;
      status: string;
      engine?: string;
      invoice_id?: string;
      message?: string;
      error?: string;
      invoice?: InvoiceRecord;
    }>
  >([]);

  useEffect(() => {
    return () => {
      for (const item of queuedRef.current) {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  function addFiles(incoming: File[]) {
    if (!incoming.length) return;
    setUploadError(null);
    const additions: QueuedFile[] = incoming.map((file, idx) => ({
      id: `${file.name}-${file.size}-${Date.now()}-${idx}`,
      file,
      previewUrl: file.type.startsWith('image/') ? URL.createObjectURL(file) : null,
    }));
    setQueued((prev) => [...prev, ...additions]);
  }

  function removeQueued(id: string) {
    setQueued((prev) => {
      const target = prev.find((q) => q.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((q) => q.id !== id);
    });
  }

  function clearQueued() {
    for (const q of queued) {
      if (q.previewUrl) URL.revokeObjectURL(q.previewUrl);
    }
    setQueued([]);
  }

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(false);
    addFiles(Array.from(e.dataTransfer.files || []));
  }

async function compressImageIfNeeded(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size <= 2.8 * 1024 * 1024) {
    return file;
  }
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      const url = URL.createObjectURL(file);
      el.onload = () => {
        URL.revokeObjectURL(url);
        resolve(el);
      };
      el.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Image decode failed'));
      };
      el.src = url;
    });
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.84)
    );
    if (!blob || blob.size >= file.size) return file;
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'invoice';
    return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}

  async function handleUpload() {
    if (!queued.length || uploading) return;
    if (!authenticated) {
      onRequireAuth();
      return;
    }
    setUploading(true);
    setUploadError(null);
    setResults([]);
    try {
      const effectiveEngine = n8nEnabled ? engine : 'gemini';
      const preparedFiles = await Promise.all(
        queued.map((q) => compressImageIfNeeded(q.file))
      );
      const data = await api.uploadInvoices(preparedFiles, effectiveEngine);
      setResults(data.results || []);
      await onInvoicesAdded();
      const savedCount = (data.results || []).filter((r) => r.status === 'saved').length;
      const failedCount = (data.results || []).filter((r) => r.status === 'failed').length;
      if (savedCount > 0) {
        clearQueued();
        onToast(`${savedCount} invoice(s) extracted with Gemini AI and saved to inbox`);
      } else if (failedCount > 0) {
        const firstErr = data.results?.find((r) => r.error)?.error;
        if (firstErr) setUploadError(firstErr);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed';
      setUploadError(msg);
      onToast(msg);
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">
          Upload &amp; scan invoices
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Snap a photo or upload invoice images and PDFs. Gemini AI extracts line items, checks tax
          calculations, and flags duplicates automatically.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        {!authenticated && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
            <span>Preview mode is active. Sign in to extract and save new invoice photos.</span>
            <button
              type="button"
              onClick={onRequireAuth}
              className="px-3 py-1.5 font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap"
            >
              Sign in
            </button>
          </div>
        )}

        {/* Active AI Engine Status */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div className="flex items-start gap-2.5">
            <Sparkles className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-xs font-semibold text-slate-900">
                Gemini AI Vision &amp; Document Extraction
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                {health?.gemini_configured
                  ? 'Active · Supports camera photos, scans, receipts, and PDF invoices.'
                  : 'Gemini AI extraction ready once GEMINI_API_KEY is configured in Settings > Secrets.'}
              </p>
            </div>
          </div>

          {n8nEnabled && (
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg text-xs">
              {(
                [
                  ['gemini', 'Gemini AI'],
                  ['auto', 'Auto (n8n → Gemini)'],
                  ['n8n', 'n8n Webhook'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setEngine(key)}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                    engine === key
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Dropzone + Camera Photo Capture */}
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center border-2 border-dashed rounded-xl py-10 px-6 cursor-pointer transition-colors ${
            dragging
              ? 'border-emerald-500 bg-emerald-50/50'
              : 'border-slate-300 bg-slate-50/50 hover:border-emerald-500'
          }`}
        >
          <FileUp className="w-9 h-9 text-emerald-600 mb-3" aria-hidden="true" />
          <span className="font-display text-base font-bold text-slate-900 text-center">
            Drop invoice photos or PDFs here
          </span>
          <span className="text-xs text-slate-500 mt-1 mb-5 text-center">
            Supports JPEG, PNG, WebP photos and PDF files · Max {health?.max_upload_mb ?? 20} MB
          </span>
          <input
            type="file"
            multiple
            accept=".pdf,.png,.jpg,.jpeg,.webp,image/*"
            onChange={(e) => {
              addFiles(Array.from(e.target.files || []));
              e.target.value = '';
            }}
            className="sr-only"
          />

          <div className="flex flex-wrap items-center justify-center gap-3">
            <span className="px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg">
              Choose Files
            </span>
            <label
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer transition-colors"
            >
              <Camera className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Take Invoice Photo</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                onChange={(e) => {
                  addFiles(Array.from(e.target.files || []));
                  e.target.value = '';
                }}
                className="sr-only"
              />
            </label>
          </div>
        </label>

        {uploadError && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{uploadError}</span>
          </div>
        )}

        {/* Photo / File Queue with Live Thumbnails */}
        {queued.length > 0 && (
          <div className="space-y-3 bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-slate-700">
                <strong className="font-semibold">{queued.length} document(s) ready</strong>
                <span className="text-slate-500"> · Click Analyse to extract with Gemini AI</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={clearQueued}
                  className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Clear all
                </button>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => void handleUpload()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{uploading ? 'Scanning with Gemini AI…' : 'Analyse & Save Invoices'}</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {queued.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center gap-3 p-2.5 bg-white border border-slate-200 rounded-lg"
                >
                  {item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      className="w-12 h-12 rounded-md object-cover border border-slate-200 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-md bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5 text-slate-500" aria-hidden="true" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-slate-900 truncate">
                      {item.file.name}
                    </p>
                    <p className="text-[11px] text-slate-500 font-mono">
                      {(item.file.size / 1024).toFixed(0)} KB
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => removeQueued(item.id)}
                    aria-label={`Remove ${item.file.name}`}
                    className="p-1.5 text-slate-400 hover:text-rose-600 rounded"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Extraction Results */}
        {results.length > 0 && (
          <div className="space-y-3 pt-2">
            <h2 className="font-display text-sm font-bold text-slate-900">
              Extraction results
            </h2>
            {results.map((r, idx) => (
              <div
                key={`${r.name}-${idx}`}
                className={`p-4 rounded-xl border text-xs ${
                  r.status === 'failed'
                    ? 'bg-rose-50 border-rose-200 text-rose-900'
                    : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2 font-semibold">
                    {r.status === 'failed' ? (
                      <AlertCircle className="w-4 h-4 text-rose-600" aria-hidden="true" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" />
                    )}
                    <span>{r.name}</span>
                    {r.engine && (
                      <span className="text-slate-500 font-normal">· via Gemini AI</span>
                    )}
                  </div>

                  {r.invoice_id && (
                    <button
                      type="button"
                      onClick={() => onOpenInvoice(r.invoice_id!)}
                      className="inline-flex items-center gap-1 font-semibold text-emerald-800 hover:text-emerald-950"
                    >
                      <span>Open report</span>
                      <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <p className="mt-1.5 text-slate-700">{r.error || r.message}</p>

                {r.invoice && (
                  <div className="mt-3 pt-3 border-t border-emerald-200/70 grid grid-cols-2 sm:grid-cols-4 gap-3 text-slate-800">
                    <div>
                      <span className="block text-[11px] text-slate-500">Invoice #</span>
                      <strong className="font-mono">{r.invoice.invoice_number}</strong>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-500">Supplier</span>
                      <strong>{r.invoice.supplier?.name}</strong>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-500">Date</span>
                      <strong className="font-mono">{r.invoice.invoice_date}</strong>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-500">Total</span>
                      <strong className="font-mono">
                        {formatMoney(r.invoice.financials?.grand_total, r.invoice.currency)}
                      </strong>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
