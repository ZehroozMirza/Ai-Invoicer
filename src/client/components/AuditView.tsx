import { useState } from 'react';
import { CheckCircle2, ArrowRight } from 'lucide-react';
import { api, formatMoney } from '../api';
import type { InvoiceRecord } from '../types';
import { StatusTag } from './StatusTag';

interface AuditViewProps {
  invoices: InvoiceRecord[];
  authenticated: boolean;
  onRequireAuth: () => void;
  onOpenInvoice: (id: string) => void;
  onUpdated: (updated: InvoiceRecord) => void;
  onToast: (msg: string) => void;
}

export function AuditView({
  invoices,
  authenticated,
  onRequireAuth,
  onOpenInvoice,
  onUpdated,
  onToast,
}: AuditViewProps) {
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const flagged = invoices.filter((inv) => inv.audit?.status !== 'verified');

  async function markVerified(id: string) {
    if (!authenticated) {
      onRequireAuth();
      return;
    }
    setUpdatingId(id);
    try {
      const updated = await api.updateInvoice(id, { audit_status: 'verified' });
      onUpdated(updated);
      onToast('Invoice marked as verified');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">
          Financial auditing
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Review potential discrepancies and confirm verification before releasing payment.
        </p>
      </div>

      <p className="text-xs text-slate-600 bg-slate-100 border border-slate-200 rounded-lg px-4 py-3">
        A flagged discrepancy is a prompt for human review against the source document, not proof
        of fraud.
      </p>

      <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
        {flagged.length === 0 ? (
          <div className="py-14 text-center text-sm text-slate-500">
            <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-2" />
            All workspace invoices are currently verified.
          </div>
        ) : (
          flagged.map((inv) => (
            <div
              key={inv.id}
              className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => onOpenInvoice(inv.id)}
                    className="font-mono text-sm font-bold text-emerald-700 hover:underline"
                  >
                    {inv.invoice_number}
                  </button>
                  <span className="text-slate-400">·</span>
                  <span className="text-sm font-semibold text-slate-900">
                    {inv.supplier?.name}
                  </span>
                  <StatusTag status={inv.audit?.status} />
                </div>

                <p className="text-xs text-slate-600">
                  {inv.audit?.findings?.filter(Boolean).join(' · ') ||
                    'Flagged for human verification.'}
                </p>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 font-mono tabular-nums pt-0.5">
                  <span>Date: {inv.invoice_date}</span>
                  <span>
                    Total: {formatMoney(inv.financials?.grand_total, inv.currency)}
                  </span>
                  <span>
                    Potential loss: {formatMoney(inv.audit?.potential_loss || 0, inv.currency)}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={updatingId === inv.id}
                  onClick={() => void markVerified(inv.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Mark Verified</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenInvoice(inv.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
                >
                  <span>Inspect</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
