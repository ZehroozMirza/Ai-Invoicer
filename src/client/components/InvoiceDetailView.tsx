import { useState, type FormEvent } from 'react';
import { ArrowLeft, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { api, formatMoney } from '../api';
import type { InvoiceRecord } from '../types';
import { StatusTag } from './StatusTag';

interface InvoiceDetailViewProps {
  invoice: InvoiceRecord;
  authenticated: boolean;
  onRequireAuth: () => void;
  onBack: () => void;
  onUpdated: (updated: InvoiceRecord) => void;
  onDeleted: (id: string) => void;
  onToast: (msg: string) => void;
}

export function InvoiceDetailView({
  invoice,
  authenticated,
  onRequireAuth,
  onBack,
  onUpdated,
  onDeleted,
  onToast,
}: InvoiceDetailViewProps) {
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [noteInput, setNoteInput] = useState('');
  const [editing, setEditing] = useState(false);

  const [editNumber, setEditNumber] = useState(invoice.invoice_number);
  const [editSupplier, setEditSupplier] = useState(invoice.supplier?.name || '');
  const [editGstin, setEditGstin] = useState(invoice.supplier?.gstin || '');
  const [editDate, setEditDate] = useState(invoice.invoice_date);
  const [editCurrency, setEditCurrency] = useState(invoice.currency || 'INR');
  const [editSubtotal, setEditSubtotal] = useState(
    invoice.financials?.subtotal != null ? String(invoice.financials.subtotal) : ''
  );
  const [editTax, setEditTax] = useState(
    invoice.financials?.tax_amount != null ? String(invoice.financials.tax_amount) : ''
  );
  const [editTotal, setEditTotal] = useState(String(invoice.financials?.grand_total ?? 0));

  function openEdit() {
    if (!authenticated) {
      onRequireAuth();
      return;
    }
    setEditNumber(invoice.invoice_number);
    setEditSupplier(invoice.supplier?.name || '');
    setEditGstin(invoice.supplier?.gstin || '');
    setEditDate(invoice.invoice_date);
    setEditCurrency(invoice.currency || 'INR');
    setEditSubtotal(
      invoice.financials?.subtotal != null ? String(invoice.financials.subtotal) : ''
    );
    setEditTax(
      invoice.financials?.tax_amount != null ? String(invoice.financials.tax_amount) : ''
    );
    setEditTotal(String(invoice.financials?.grand_total ?? 0));
    setEditing(true);
  }

  async function saveDetails(e: FormEvent) {
    e.preventDefault();
    if (!authenticated) {
      onRequireAuth();
      return;
    }
    setSaving(true);
    try {
      const updated = await api.updateInvoice(invoice.id, {
        invoice_number: editNumber.trim(),
        supplier_name: editSupplier.trim(),
        supplier_gstin: editGstin.trim() || null,
        invoice_date: editDate,
        currency: editCurrency,
        subtotal: editSubtotal.trim() ? Number(editSubtotal) : null,
        tax_amount: editTax.trim() ? Number(editTax) : null,
        grand_total: Number(editTotal),
      });
      onUpdated(updated);
      setEditing(false);
      onToast('Invoice details updated');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  }

  async function updateStatus(patch: { payment_status?: string; audit_status?: string }) {
    if (!authenticated) {
      onRequireAuth();
      return;
    }
    setSaving(true);
    try {
      const updated = await api.updateInvoice(invoice.id, patch);
      onUpdated(updated);
      onToast('Invoice updated');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Update failed');
    } finally {
      setSaving(false);
    }
  }

  async function addFindingNote(e: FormEvent) {
    e.preventDefault();
    if (!authenticated) {
      onRequireAuth();
      return;
    }
    const trimmed = noteInput.trim();
    if (!trimmed) return;
    setSaving(true);
    try {
      const updated = await api.updateInvoice(invoice.id, { finding_note: trimmed });
      onUpdated(updated);
      setNoteInput('');
      onToast('Audit note added');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not save note');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!authenticated) {
      onRequireAuth();
      return;
    }
    setSaving(true);
    try {
      await api.deleteInvoice(invoice.id);
      onDeleted(invoice.id);
      onToast('Invoice deleted');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed');
      setSaving(false);
    }
  }

  const findings = (invoice.audit?.findings || []).filter(Boolean);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-950 mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Back to inbox</span>
          </button>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-2xl font-bold font-mono text-slate-950">
              {invoice.invoice_number}
            </h1>
            <StatusTag status={invoice.audit?.status} />
            <StatusTag status={invoice.payment?.status} />
          </div>
          <p className="text-sm text-slate-500 mt-1">
            {invoice.supplier?.name} · {invoice.invoice_date} · Source: {invoice.source}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!editing && (
            <button
              type="button"
              onClick={openEdit}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Edit Details</span>
            </button>
          )}

          {!confirmDelete ? (
            <button
              type="button"
              onClick={() => {
                if (!authenticated) {
                  onRequireAuth();
                  return;
                }
                setConfirmDelete(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Delete Invoice</span>
            </button>
          ) : (
            <div className="flex items-center gap-2 bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5">
              <span className="text-xs font-medium text-rose-800">Confirm delete?</span>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleDelete()}
                className="px-2.5 py-1 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Inline Edit Form */}
      {editing && (
        <form
          onSubmit={(e) => void saveDetails(e)}
          className="bg-white border border-emerald-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-slate-900">
              Edit invoice fields
            </h2>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="p-1 text-slate-400 hover:text-slate-700"
              aria-label="Cancel editing"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
            <label className="font-medium text-slate-700">
              Invoice number
              <input
                required
                type="text"
                value={editNumber}
                onChange={(e) => setEditNumber(e.target.value)}
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </label>
            <label className="font-medium text-slate-700">
              Supplier name
              <input
                required
                type="text"
                value={editSupplier}
                onChange={(e) => setEditSupplier(e.target.value)}
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </label>
            <label className="font-medium text-slate-700">
              Supplier GSTIN
              <input
                type="text"
                value={editGstin}
                onChange={(e) => setEditGstin(e.target.value)}
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </label>
            <label className="font-medium text-slate-700">
              Invoice date
              <input
                required
                type="date"
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </label>
            <label className="font-medium text-slate-700">
              Currency
              <select
                value={editCurrency}
                onChange={(e) => setEditCurrency(e.target.value)}
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              >
                <option value="INR">INR</option>
                <option value="USD">USD</option>
                <option value="EUR">EUR</option>
                <option value="GBP">GBP</option>
              </select>
            </label>
            <label className="font-medium text-slate-700">
              Subtotal
              <input
                type="number"
                step="0.01"
                value={editSubtotal}
                onChange={(e) => setEditSubtotal(e.target.value)}
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </label>
            <label className="font-medium text-slate-700">
              Generic tax
              <input
                type="number"
                step="0.01"
                value={editTax}
                onChange={(e) => setEditTax(e.target.value)}
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </label>
            <label className="font-medium text-slate-700">
              Grand total
              <input
                required
                type="number"
                step="0.01"
                value={editTotal}
                onChange={(e) => setEditTotal(e.target.value)}
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{saving ? 'Saving…' : 'Save Changes'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Review & Payment Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-6">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1.5">
              Audit review status
            </label>
            <select
              disabled={saving}
              value={invoice.audit?.status || 'review'}
              onChange={(e) => void updateStatus({ audit_status: e.target.value })}
              className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg"
            >
              <option value="verified">Verified</option>
              <option value="warning">Warning</option>
              <option value="critical">Critical</option>
              <option value="review">Needs review</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1.5">
              Payment status
            </label>
            <select
              disabled={saving}
              value={invoice.payment?.status || 'unknown'}
              onChange={(e) => void updateStatus({ payment_status: e.target.value })}
              className="px-3 py-1.5 text-xs font-medium bg-slate-50 border border-slate-200 rounded-lg"
            >
              <option value="paid">Paid</option>
              <option value="pending">Pending</option>
              <option value="unknown">Unknown</option>
            </select>
          </div>
        </div>

        <div className="text-right">
          <span className="block text-xs text-slate-500">Grand total</span>
          <span className="font-display text-2xl font-bold text-slate-950 font-mono tabular-nums">
            {formatMoney(invoice.financials?.grand_total, invoice.currency)}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Metadata & Financials */}
        <div className="lg:col-span-5 space-y-5">
          <section className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="font-display text-base font-bold text-slate-900 mb-4">
              Invoice metadata
            </h2>
            <dl className="divide-y divide-slate-100 text-xs">
              {[
                ['Supplier', invoice.supplier?.name],
                ['Supplier GSTIN', invoice.supplier?.gstin || 'Not recorded'],
                ['Buyer', invoice.buyer?.name || 'Not recorded'],
                ['Invoice date', invoice.invoice_date],
                ['Due date', invoice.due_date || 'Not recorded'],
                ['Currency', invoice.currency],
              ].map(([label, val]) => (
                <div key={String(label)} className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="font-medium text-slate-900 text-right">{val}</dd>
                </div>
              ))}
            </dl>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="font-display text-base font-bold text-slate-900 mb-4">
              Financial breakdown
            </h2>
            <dl className="divide-y divide-slate-100 text-xs">
              {[
                ['Subtotal', invoice.financials?.subtotal],
                ['Discount', invoice.financials?.discount],
                ['Taxable amount', invoice.financials?.taxable_amount],
                ['Generic tax', invoice.financials?.tax_amount],
                ['CGST', invoice.financials?.cgst],
                ['SGST', invoice.financials?.sgst],
                ['IGST', invoice.financials?.igst],
                ['Grand total', invoice.financials?.grand_total],
                ['Potential leakage', invoice.audit?.potential_loss],
              ]
                .filter(([, value]) => value != null)
                .map(([label, value]) => (
                  <div key={String(label)} className="py-2.5 flex justify-between gap-4">
                    <dt className="text-slate-500">{label}</dt>
                    <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatMoney(Number(value), invoice.currency)}
                    </dd>
                  </div>
                ))}
            </dl>
          </section>
        </div>

        {/* Line Items & Audit Findings */}
        <div className="lg:col-span-7 space-y-5">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-bold text-slate-900">
                Line items
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                    <th className="py-3 px-4">Description</th>
                    <th className="py-3 px-4 text-right">Qty</th>
                    <th className="py-3 px-4 text-right">Unit price</th>
                    <th className="py-3 px-4 text-right">Line total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {(invoice.items || []).map((item, idx) => (
                    <tr key={`${item.name}-${idx}`}>
                      <td className="py-3 px-4 font-medium text-slate-900">{item.name}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {item.quantity ?? '—'} {item.unit || ''}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {item.unit_price != null
                          ? formatMoney(item.unit_price, invoice.currency)
                          : '—'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {item.total != null
                          ? formatMoney(item.total, invoice.currency)
                          : item.unit_price_incl_tax != null
                            ? formatMoney(item.unit_price_incl_tax, invoice.currency)
                            : '—'}
                      </td>
                    </tr>
                  ))}
                  {(!invoice.items || invoice.items.length === 0) && (
                    <tr>
                      <td colSpan={4} className="py-8 text-center text-slate-500">
                        No line items recorded.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-xl p-5">
            <h2 className="font-display text-base font-bold text-slate-900 mb-3">
              Audit notes &amp; observations
            </h2>
            {findings.length > 0 ? (
              <ul className="space-y-2 mb-4 text-xs text-slate-700 list-disc pl-5">
                {findings.map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate-500 mb-4">
                No discrepancy flags recorded for this invoice.
              </p>
            )}

            <form onSubmit={addFindingNote} className="flex gap-2">
              <input
                type="text"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="Add reviewer note..."
                className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
              />
              <button
                type="submit"
                disabled={saving || !noteInput.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Add Note</span>
              </button>
            </form>

            <details className="mt-5 pt-4 border-t border-slate-100 text-xs">
              <summary className="cursor-pointer font-medium text-slate-600 hover:text-slate-900">
                Inspect full structured record
              </summary>
              <pre className="mt-3 p-3 bg-slate-50 border border-slate-200 rounded-lg overflow-x-auto font-mono text-[11px] text-slate-700">
                {JSON.stringify(invoice, null, 2)}
              </pre>
            </details>
          </section>
        </div>
      </div>
    </div>
  );
}
