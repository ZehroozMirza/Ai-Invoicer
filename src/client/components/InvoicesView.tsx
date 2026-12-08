import { useMemo, useState } from 'react';
import { ArrowUpDown, Download, Search, Upload } from 'lucide-react';
import { formatMoney } from '../api';
import type { InvoiceRecord, WorkspaceView } from '../types';
import { StatusTag } from './StatusTag';

interface InvoicesViewProps {
  invoices: InvoiceRecord[];
  onNavigate: (view: WorkspaceView) => void;
  onOpenInvoice: (id: string) => void;
}

const AUDIT_FILTERS = ['all', 'verified', 'warning', 'critical', 'review'] as const;

type SortKey = 'date' | 'amount' | 'number';

export function InvoicesView({
  invoices,
  onNavigate,
  onOpenInvoice,
}: InvoicesViewProps) {
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [auditFilter, setAuditFilter] = useState<string>('all');
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortAsc, setSortAsc] = useState(false);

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

        <div className="flex items-center gap-2.5 shrink-0">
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
            onClick={() => onNavigate('upload')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Upload Invoice</span>
          </button>
        </div>
      </div>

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
