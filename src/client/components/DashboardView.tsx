import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  FileSpreadsheet,
  Coins,
  Receipt,
  Upload,
  Mail,
  Sparkles,
} from 'lucide-react';
import { formatMoney } from '../api';
import type { InvoiceRecord, WorkspaceView } from '../types';
import { StatusTag } from './StatusTag';

interface DashboardViewProps {
  invoices: InvoiceRecord[];
  authenticated?: boolean;
  n8nEnabled?: boolean;
  onNavigate: (view: WorkspaceView) => void;
  onOpenInvoice: (id: string) => void;
  onLoadSample?: () => void;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function DashboardView({
  invoices,
  authenticated = false,
  n8nEnabled = false,
  onNavigate,
  onOpenInvoice,
  onLoadSample,
}: DashboardViewProps) {
  const [hoveredMonth, setHoveredMonth] = useState<number | null>(null);

  const currencies = useMemo(() => {
    const set = new Set<string>();
    for (const inv of invoices) {
      set.add(inv.currency || 'INR');
    }
    return set.size > 0 ? Array.from(set) : ['INR'];
  }, [invoices]);

  const [selectedCurrency, setSelectedCurrency] = useState<string>(currencies[0]);
  const activeCurrency = currencies.includes(selectedCurrency)
    ? selectedCurrency
    : currencies[0];

  const scopedInvoices = useMemo(
    () => invoices.filter((inv) => (inv.currency || 'INR') === activeCurrency),
    [invoices, activeCurrency]
  );

  const totalSpend = scopedInvoices.reduce(
    (sum, inv) => sum + Number(inv.financials?.grand_total || 0),
    0
  );
  const totalTax = scopedInvoices.reduce(
    (sum, inv) =>
      sum +
      Number(inv.financials?.cgst || 0) +
      Number(inv.financials?.sgst || 0) +
      Number(inv.financials?.igst || 0) +
      (inv.financials?.cgst == null &&
      inv.financials?.sgst == null &&
      inv.financials?.igst == null
        ? Number(inv.financials?.tax_amount || 0)
        : 0),
    0
  );
  const flaggedInvoices = scopedInvoices.filter((inv) => inv.audit?.status !== 'verified');
  const potentialLoss = flaggedInvoices.reduce(
    (sum, inv) => sum + Number(inv.audit?.potential_loss || 0),
    0
  );

  const monthlyTotals = Array.from({ length: 12 }, (_, idx) => {
    const monthIndex = idx + 1;
    const matching = scopedInvoices.filter(
      (inv) => Number(inv.invoice_date?.slice(5, 7)) === monthIndex
    );
    return {
      label: MONTHS[idx],
      count: matching.length,
      amount: matching.reduce(
        (sum, inv) => sum + Number(inv.financials?.grand_total || 0),
        0
      ),
    };
  });
  const maxMonthAmount = Math.max(...monthlyTotals.map((m) => m.amount), 1);

  const supplierMap = new Map<string, { total: number; count: number }>();
  for (const inv of scopedInvoices) {
    const name = inv.supplier?.name || 'Unknown';
    const current = supplierMap.get(name) || { total: 0, count: 0 };
    current.total += Number(inv.financials?.grand_total || 0);
    current.count += 1;
    supplierMap.set(name, current);
  }
  const topSuppliers = Array.from(supplierMap.entries())
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 5);
  const maxSupplierTotal = topSuppliers[0]?.[1].total || 1;

  return (
    <div className="space-y-6">
      {/* Page Heading */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">
            Financial overview
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Workspace ledger, supplier concentration, and flagged invoice alerts ({activeCurrency}).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {currencies.length > 1 && (
            <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg text-xs">
              {currencies.map((cur) => (
                <button
                  key={cur}
                  type="button"
                  onClick={() => setSelectedCurrency(cur)}
                  className={`px-2.5 py-1.5 rounded-md font-mono font-semibold transition-colors whitespace-nowrap ${
                    activeCurrency === cur
                      ? 'bg-white text-slate-950 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {cur}
                </button>
              ))}
            </div>
          )}
          {n8nEnabled ? (
            <button
              type="button"
              onClick={() => onNavigate('email')}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Mail className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sync Email</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('chat')}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
              <span>AI Assistant</span>
            </button>
          )}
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

      {/* Empty Live Workspace Quick-Start */}
      {authenticated && invoices.length === 0 && (
        <div className="bg-white border border-emerald-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-bold text-slate-950">
              Your live workspace is ready
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              Preview mock data is hidden while signed in. Upload an invoice photo or PDF, add an
              invoice manually, or load sample invoices to explore reports right away.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('upload')}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap"
            >
              Upload Photo / PDF
            </button>
            <button
              type="button"
              onClick={() => onNavigate('invoices')}
              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              Open Inbox
            </button>
            {onLoadSample && (
              <button
                type="button"
                onClick={onLoadSample}
                className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 underline whitespace-nowrap"
              >
                Load sample data
              </button>
            )}
          </div>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Total invoices</span>
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" aria-hidden="true" />
          </div>
          <p className="font-display text-2xl font-bold text-slate-950 tabular-nums mt-2.5">
            {scopedInvoices.length}
          </p>
          <p className="text-xs text-slate-500 mt-1">{activeCurrency} workspace records</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Recorded spend</span>
            <ArrowUpRight className="w-4 h-4 text-sky-600" aria-hidden="true" />
          </div>
          <p className="font-display text-2xl font-bold text-slate-950 tabular-nums mt-2.5">
            {formatMoney(totalSpend, activeCurrency)}
          </p>
          <p className="text-xs text-slate-500 mt-1">Combined invoice total</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Recorded tax</span>
            <Coins className="w-4 h-4 text-amber-600" aria-hidden="true" />
          </div>
          <p className="font-display text-2xl font-bold text-slate-950 tabular-nums mt-2.5">
            {formatMoney(totalTax, activeCurrency)}
          </p>
          <p className="text-xs text-slate-500 mt-1">GST &amp; extracted tax components</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500">
            <span>Potential leakage</span>
            <AlertTriangle className="w-4 h-4 text-rose-600" aria-hidden="true" />
          </div>
          <p className="font-display text-2xl font-bold text-slate-950 tabular-nums mt-2.5">
            {formatMoney(potentialLoss, activeCurrency)}
          </p>
          <p className="text-xs text-slate-500 mt-1 tabular-nums">
            {flaggedInvoices.length} invoices flagged for review
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Monthly expenditure
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Hover a month bar to inspect recorded invoice volume
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {hoveredMonth !== null
                ? `${monthlyTotals[hoveredMonth].label}: ${formatMoney(monthlyTotals[hoveredMonth].amount, activeCurrency)} (${monthlyTotals[hoveredMonth].count})`
                : `${activeCurrency} Ledger`}
            </span>
          </div>

          <div className="h-52 flex items-end gap-2.5 border-b border-slate-200 pb-1">
            {monthlyTotals.map((m, idx) => {
              const heightPct = m.amount > 0 ? Math.max((m.amount / maxMonthAmount) * 100, 4) : 2;
              return (
                <button
                  key={m.label}
                  type="button"
                  onMouseEnter={() => setHoveredMonth(idx)}
                  onMouseLeave={() => setHoveredMonth(null)}
                  onFocus={() => setHoveredMonth(idx)}
                  onBlur={() => setHoveredMonth(null)}
                  aria-label={`${m.label}: ${formatMoney(m.amount, activeCurrency)} across ${m.count} invoices`}
                  className="flex-1 h-full flex items-end justify-center group focus:outline-none"
                >
                  <div
                    style={{ height: `${heightPct}%` }}
                    className={`w-full max-w-[30px] rounded-t transition-colors ${
                      hoveredMonth === idx
                        ? 'bg-emerald-700'
                        : m.amount > 0
                          ? 'bg-emerald-500/90 group-hover:bg-emerald-600'
                          : 'bg-slate-200'
                    }`}
                  />
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-12 gap-2.5 mt-2 text-center text-[11px] font-medium text-slate-500">
            {monthlyTotals.map((m) => (
              <span key={m.label}>{m.label}</span>
            ))}
          </div>
        </section>

        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Top suppliers
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">Ranked by invoice total</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('suppliers')}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
            >
              View all →
            </button>
          </div>

          {topSuppliers.length === 0 ? (
            <div className="py-12 text-center text-sm text-slate-500">
              No supplier data recorded yet.
            </div>
          ) : (
            <div className="space-y-4">
              {topSuppliers.map(([name, info]) => (
                <div key={name}>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-semibold text-slate-800 truncate pr-3">{name}</span>
                    <span className="font-mono text-slate-700 tabular-nums shrink-0">
                      {formatMoney(info.total, activeCurrency)}
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      style={{ width: `${(info.total / maxSupplierTotal) * 100}%` }}
                      className="h-full bg-emerald-600 rounded-full"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Lower Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Recent invoices
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Click any invoice to review extracted line items
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('invoices')}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
            >
              Open inbox →
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="py-3 px-4">Invoice</th>
                  <th className="py-3 px-4">Supplier</th>
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Audit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {scopedInvoices.slice(0, 6).map((inv) => (
                  <tr
                    key={inv.id}
                    onClick={() => onOpenInvoice(inv.id)}
                    className="hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4 font-mono font-medium text-emerald-700 whitespace-nowrap">
                      {inv.invoice_number}
                    </td>
                    <td className="py-3 px-4 text-slate-800 font-medium">
                      {inv.supplier?.name}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-500 tabular-nums whitespace-nowrap">
                      {inv.invoice_date}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatMoney(inv.financials?.grand_total, inv.currency)}
                    </td>
                    <td className="py-3 px-4">
                      <StatusTag status={inv.audit?.status} />
                    </td>
                  </tr>
                ))}
                {scopedInvoices.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-slate-500">
                      <Receipt className="w-6 h-6 mx-auto mb-2 text-slate-400" />
                      No invoices yet. Upload a document to begin.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900">
                Financial alerts
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Discrepancies requiring human confirmation
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('audit')}
              className="text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
            >
              Review all →
            </button>
          </div>

          {flaggedInvoices.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-500">
              All invoices are verified with no pending flags.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {flaggedInvoices.slice(0, 4).map((inv) => (
                <button
                  key={inv.id}
                  type="button"
                  onClick={() => onOpenInvoice(inv.id)}
                  className="w-full text-left py-3.5 hover:bg-slate-50 -mx-2 px-2 rounded-lg transition-colors flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
                      <span className="font-mono">{inv.invoice_number}</span>
                      <span className="text-slate-400">·</span>
                      <span className="truncate">{inv.supplier?.name}</span>
                    </div>
                    <p className="text-xs text-slate-500 mt-1 line-clamp-2">
                      {inv.audit?.findings?.filter(Boolean)[0] ||
                        'Flagged for manual verification.'}
                    </p>
                  </div>
                  <StatusTag status={inv.audit?.status} />
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
