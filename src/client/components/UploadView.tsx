import { useState, type DragEvent } from 'react';
import { CheckCircle2, FileUp, AlertCircle, ArrowRight } from 'lucide-react';
import { api, formatMoney } from '../api';
import type { HealthStatus, InvoiceRecord } from '../types';

interface UploadViewProps {
  health: HealthStatus | null;
  onInvoicesAdded: () => Promise<void>;
  onOpenInvoice: (id: string) => void;
  onToast: (msg: string) => void;
}

export function UploadView({
  health,
  onInvoicesAdded,
  onOpenInvoice,
  onToast,
}: UploadViewProps) {
  const [files, setFiles] = useState<File[]>([]);
  const [engine, setEngine] = useState<'auto' | 'n8n' | 'gemini'>('auto');
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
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

  function handleDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(false);
    const dropped = Array.from(e.dataTransfer.files || []);
    if (dropped.length) setFiles(dropped);
  }

  async function handleUpload() {
    if (!files.length || uploading) return;
    setUploading(true);
    setResults([]);
    try {
      const data = await api.uploadInvoices(files, engine);
      setResults(data.results || []);
      await onInvoicesAdded();
      const savedCount = (data.results || []).filter((r) => r.status === 'saved').length;
      if (savedCount > 0) {
        onToast(`${savedCount} invoice(s) extracted and added to inbox`);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">
          Upload &amp; extract invoices
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Documents are validated byte-for-byte, extracted via n8n or Gemini AI, and saved directly
          to your workspace inbox.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        {/* Engine Selector */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <p className="text-xs font-semibold text-slate-900">Extraction engine</p>
            <p className="text-xs text-slate-500 mt-0.5">
              {health?.n8n_invoice_configured
                ? 'n8n invoice webhook is configured; Auto routes through n8n first.'
                : 'n8n invoice webhook is not configured; Auto uses built-in Gemini AI.'}
            </p>
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg text-xs">
            {(
              [
                ['auto', 'Auto (n8n → Gemini)'],
                ['gemini', 'Gemini AI'],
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
        </div>

        {/* Dropzone */}
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center border-2 border-dashed rounded-xl py-12 px-6 cursor-pointer transition-colors ${
            dragging
              ? 'border-emerald-500 bg-emerald-50/50'
              : 'border-slate-300 bg-slate-50/50 hover:border-emerald-500'
          }`}
        >
          <FileUp className="w-9 h-9 text-emerald-600 mb-3" aria-hidden="true" />
          <span className="font-display text-base font-bold text-slate-900">
            Drop PDF or invoice images here
          </span>
          <span className="text-xs text-slate-500 mt-1 mb-4">
            Supports PDF, PNG, JPEG, WebP · Maximum {health?.max_upload_mb ?? 20} MB
          </span>
          <input
            type="file"
            multiple
            accept=".pdf,.png,.jpg,.jpeg,.webp,image/webp"
            onChange={(e) => setFiles(Array.from(e.target.files || []))}
            className="sr-only"
          />
          <span className="px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-lg">
            Browse files
          </span>
        </label>

        {files.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 border border-slate-200 rounded-lg px-4 py-3">
            <div className="text-xs text-slate-700">
              <strong className="font-semibold">{files.length} file(s) selected:</strong>{' '}
              {files.map((f) => f.name).join(', ')}
            </div>
            <button
              type="button"
              disabled={uploading}
              onClick={() => void handleUpload()}
              className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              {uploading ? 'Extracting & Auditing…' : 'Analyse & Save Invoices'}
            </button>
          </div>
        )}

        {results.length > 0 && (
          <div className="space-y-3 pt-2">
            <h2 className="font-display text-sm font-bold text-slate-900">
              Processing results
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
                      <span className="text-slate-500 font-normal">· via {r.engine}</span>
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
