import { useMemo, useState, type FormEvent } from 'react';
import { ArrowUpDown, Download, Plus, Search, Upload, X } from 'lucide-react';
import { api, formatMoney } from '../api';
import type { InvoiceRecord, WorkspaceView } from '../types';
import { StatusTag } from './StatusTag';

interface InvoicesViewProps {
  invoices: InvoiceRecord[];
  authenticated: boolean;
  onRequireAuth: () => void;
  onNavigate: (view: WorkspaceView) => void;
  onOpenInvoice: (id: string) => void;
  onCreated: (created: InvoiceRecord) => void;
  onToast: (msg: string) => void;
}

const AUDIT_FILTERS = ['all', 'verified', 'warning', 'critical', 'review'] as const;

type SortKey = 'date' | 'amount' | 'number';

export function InvoicesView({
  invoices,
  authenticated,
  onRequireAuth,
  onNavigate,
  onOpenInvoice,
  onCreated,
  onToast,
}: InvoicesViewProps) {
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [auditFilter, setAuditFilter] = useState<string>('all');
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortAsc, setSortAsc] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [savingNew, setSavingNew] = useState(false);
  const [newNumber, setNewNumber] = useState('');
  const [newSupplier, setNewSupplier] = useState('');
  const [newDate, setNewDate] = useState(new Date().toISOString().slice(0, 10));
  const [newCurrency, setNewCurrency] = useState('INR');
  const [newSubtotal, setNewSubtotal] = useState('');
  const [newTax, setNewTax] = useState('');
  const [newTotal, setNewTotal] = useState('');
  const [newItemName, setNewItemName] = useState('');
  const [newPaymentStatus, setNewPaymentStatus] = useState('pending');

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = invoices.filter((inv) => {
      if (q) {
        const hay = `${inv.invoice_number} ${inv.supplier?.name || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (sourceFilter && inv.source !== sourceFilter) return false;
      if (paymentFilter && (inv.payment?.status || 'unknown') !== paymentFilter) return false;
      if (auditFilter !== 'all' && inv.audit?.status !== auditFilter) return false;
      return true;
    });

    return [...list].sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'date') {
        cmp = (a.invoice_date || '').localeCompare(b.invoice_date || '');
      } else if (sortKey === 'amount') {
        cmp =
          Number(a.financials?.grand_total || 0) -
          Number(b.financials?.grand_total || 0);
      } else {
        cmp = (a.invoice_number || '').localeCompare(b.invoice_number || '');
      }
      return sortAsc ? cmp : -cmp;
    });
  }, [invoices, search, sourceFilter, paymentFilter, auditFilter, sortKey, sortAsc]);

  function exportCsv() {
    const headers = [
      'Invoice Number',
      'Supplier',
      'Invoice Date',
      'Currency',
      'Grand Total',
      'Source',
      'Audit Status',
      'Payment Status',
    ];
    const rows = filtered.map((inv) => [
      inv.invoice_number,
      inv.supplier?.name || '',
      inv.invoice_date,
      inv.currency,
      String(inv.financials?.grand_total ?? 0),
      inv.source,
      inv.audit?.status || 'unknown',
      inv.payment?.status || 'unknown',
    ]);
    const csv = [headers, ...rows]
      .map((cols) => cols.map((c) => `"${c.replaceAll('"', '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'auditguard-invoices.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!newSupplier.trim() || !newTotal.trim()) return;
    setSavingNew(true);
    try {
      const grandTotalNum = Number(newTotal);
      const subtotalNum = newSubtotal.trim() ? Number(newSubtotal) : null;
      const taxNum = newTax.trim() ? Number(newTax) : null;
      const created = await api.createInvoice({
        invoice_number: newNumber.trim() || undefined,
        invoice_date: newDate,
        currency: newCurrency,
        supplier_name: newSupplier.trim(),
        subtotal: subtotalNum,
        tax_amount: taxNum,
        grand_total: grandTotalNum,
        payment_status: newPaymentStatus,
        items: newItemName.trim()
          ? [
              {
                name: newItemName.trim(),
                quantity: 1,
                unit: 'unit',
                unit_price: subtotalNum ?? grandTotalNum,
                total: grandTotalNum,
              },
            ]
          : [],
      });
      onCreated(created);
      onToast(`Invoice ${created.invoice_number} added`);
      setCreateOpen(false);
      setNewNumber('');
      setNewSupplier('');
      setNewSubtotal('');
      setNewTax('');
      setNewTotal('');
      setNewItemName('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not add invoice');
    } finally {
      setSavingNew(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">
            Invoice inbox
          </h1>
          <p className="text-sm text-slate-500 mt-1 tabular-nums">
            {filtered.length} of {invoices.length} invoices shown
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={exportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Export CSV</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!authenticated) {
                onRequireAuth();
                return;
              }
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Add Manual</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('upload')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Upload Photo / PDF</span>
          </button>
        </div>
      </div>

      {/* Add Manual Invoice Form */}
      {createOpen && (
        <form
          onSubmit={(e) => void handleCreate(e)}
          className="bg-white border border-emerald-200 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-slate-900">
              Add invoice manually
            </h2>
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="p-1 text-slate-400 hover:text-slate-700"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="font-medium text-slate-700">
              Supplier name *
              <input
                required
                type="text"
                value={newSupplier}
                onChange={(e) => setNewSupplier(e.target.value)}
                placeholder="e.g. Apex Steel Works"
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </label>
            <label className="font-medium text-slate-700">
              Invoice number
              <input
                type="text"
                value={newNumber}
                onChange={(e) => setNewNumber(e.target.value)}
                placeholder="Auto-generated if blank"
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </label>
            <label className="font-medium text-slate-700">
              Invoice date *
              <input
                required
                type="date"
                value={newDate}
                onChange={(e) => setNewDate(e.target.value)}
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </label>
            <label className="font-medium text-slate-700">
              Currency
              <select
                value={newCurrency}
                onChange={(e) => setNewCurrency(e.target.value)}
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
                value={newSubtotal}
                onChange={(e) => setNewSubtotal(e.target.value)}
                placeholder="Optional"
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </label>
            <label className="font-medium text-slate-700">
              Tax amount
              <input
                type="number"
                step="0.01"
                value={newTax}
                onChange={(e) => setNewTax(e.target.value)}
                placeholder="Optional"
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </label>
            <label className="font-medium text-slate-700">
              Grand total *
              <input
                required
                type="number"
                step="0.01"
                min="0"
                value={newTotal}
                onChange={(e) => setNewTotal(e.target.value)}
                placeholder="0.00"
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </label>
            <label className="font-medium text-slate-700">
              Primary item description
              <input
                type="text"
                value={newItemName}
                onChange={(e) => setNewItemName(e.target.value)}
                placeholder="e.g. Office supplies"
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              />
            </label>
            <label className="font-medium text-slate-700">
              Payment status
              <select
                value={newPaymentStatus}
                onChange={(e) => setNewPaymentStatus(e.target.value)}
                className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg"
              >
                <option value="pending">Pending</option>
                <option value="paid">Paid</option>
                <option value="unknown">Unknown</option>
              </select>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingNew}
              className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg"
            >
              {savingNew ? 'Saving…' : 'Save Invoice'}
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {/* Toolbar */}
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
            <div className="relative flex-1 max-w-xs">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search invoice or supplier..."
                aria-label="Search invoices"
                className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 focus:bg-white"
              />
            </div>

            <select
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              aria-label="Filter by source"
              className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
            >
              <option value="">All sources</option>
              <option value="manual">Manual</option>
              <option value="bulk">Bulk</option>
              <option value="gmail">Gmail</option>
            </select>

            <select
              value={paymentFilter}
              onChange={(e) => setPaymentFilter(e.target.value)}
              aria-label="Filter by payment status"
              className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
            >
              <option value="">All payments</option>
              <option value="paid">Paid</option>
              <option value="pending">Pending</option>
              <option value="unknown">Unknown</option>
            </select>
          </div>

          {/* Interactive Audit Filter Tabs */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
            {AUDIT_FILTERS.map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setAuditFilter(status)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                  auditFilter === status
                    ? 'bg-white text-slate-950 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {status}
              </button>
            ))}
          </div>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => toggleSort('number')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    <span>Invoice</span>
                    <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-3 px-4">Supplier</th>
                <th className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => toggleSort('date')}
                    className="inline-flex items-center gap-1 hover:text-slate-900"
                  >
                    <span>Date</span>
                    <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-3 px-4 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('amount')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 ml-auto"
                  >
                    <span>Amount</span>
                    <ArrowUpDown className="w-3 h-3" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-3 px-4">Source</th>
                <th className="py-3 px-4">Audit</th>
                <th className="py-3 px-4">Payment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {filtered.map((inv) => (
                <tr
                  key={inv.id}
                  onClick={() => onOpenInvoice(inv.id)}
                  className="hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  <td className="py-3.5 px-4 font-mono font-semibold text-emerald-700 whitespace-nowrap">
                    {inv.invoice_number}
                  </td>
                  <td className="py-3.5 px-4 font-medium text-slate-900">
                    {inv.supplier?.name}
                  </td>
                  <td className="py-3.5 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                    {inv.invoice_date}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono font-semibold text-slate-950 tabular-nums whitespace-nowrap">
                    {formatMoney(inv.financials?.grand_total, inv.currency)}
                  </td>
                  <td className="py-3.5 px-4 text-slate-600 capitalize">{inv.source}</td>
                  <td className="py-3.5 px-4">
                    <StatusTag status={inv.audit?.status} />
                  </td>
                  <td className="py-3.5 px-4">
                    <StatusTag status={inv.payment?.status} />
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    No matching invoices found. Try clearing your search or upload a new invoice.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
