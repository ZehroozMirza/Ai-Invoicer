import { useMemo, useState } from 'react';
import { Search, Sparkles, Upload } from 'lucide-react';
import { api, formatMoney } from '../api';
import type { InvoiceRecord, WorkspaceView } from '../types';

interface SuppliersViewProps {
  invoices: InvoiceRecord[];
  authenticated: boolean;
  onRequireAuth: () => void;
  onNavigate: (view: WorkspaceView) => void;
  onOpenInvoice: (id: string) => void;
  onLoadSample: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function SuppliersView({
  invoices,
  authenticated,
  onRequireAuth,
  onNavigate,
  onOpenInvoice,
  onLoadSample,
  onToast,
}: SuppliersViewProps) {
  const [search, setSearch] = useState('');
  const [currencyFilter, setCurrencyFilter] = useState('');
  const [productFocus, setProductFocus] = useState('');
  const [analysing, setAnalysing] = useState(false);
  const [analysisText, setAnalysisText] = useState<string | null>(null);
  const [analysisEngine, setAnalysisEngine] = useState<string | null>(null);
  const [selectedSupplierKey, setSelectedSupplierKey] = useState<string | null>(null);

  const currencies = useMemo(() => {
    const set = new Set<string>();
    for (const inv of invoices) {
      set.add(inv.currency || 'INR');
    }
    return Array.from(set).sort();
  }, [invoices]);

  const suppliers = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        name: string;
        currency: string;
        count: number;
        total: number;
        flagged: number;
        items: Set<string>;
        invoices: InvoiceRecord[];
      }
    >();
    const q = search.trim().toLowerCase();

    for (const inv of invoices) {
      const name = inv.supplier?.name || 'Unknown';
      const cur = inv.currency || 'INR';
      if (currencyFilter && cur !== currencyFilter) continue;

      const itemNames = (inv.items || []).map((i) => i.name).filter(Boolean);
      if (q) {
        const hay = `${name} ${itemNames.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }

      const key = `${name}|${cur}`;
      const entry = map.get(key) || {
        key,
        name,
        currency: cur,
        count: 0,
        total: 0,
        flagged: 0,
        items: new Set<string>(),
        invoices: [],
      };
      entry.count += 1;
      entry.total += Number(inv.financials?.grand_total || 0);
      if (inv.audit?.status !== 'verified') entry.flagged += 1;
      for (const itemName of itemNames) {
        entry.items.add(itemName);
      }
      entry.invoices.push(inv);
      map.set(key, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [invoices, search, currencyFilter]);

  const currencyTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const s of suppliers) {
      totals.set(s.currency, (totals.get(s.currency) || 0) + s.total);
    }
    return totals;
  }, [suppliers]);

  // Instant unit-price comparison for items appearing across multiple lines
  const itemComparisons = useMemo(() => {
    const items = new Map<
      string,
      Array<{
        itemName: string;
        supplier: string;
        currency: string;
        unitPrice: number;
        unit: string;
        invoiceId: string;
        invoiceNumber: string;
      }>
    >();

    for (const inv of invoices) {
      const cur = inv.currency || 'INR';
      if (currencyFilter && cur !== currencyFilter) continue;
      for (const it of inv.items || []) {
        if (!it.name || it.unit_price == null || it.unit_price <= 0) continue;
        const norm = it.name.trim().toLowerCase();
        const arr = items.get(norm) || [];
        arr.push({
          itemName: it.name.trim(),
          supplier: inv.supplier?.name || 'Unknown',
          currency: cur,
          unitPrice: Number(it.unit_price),
          unit: it.unit || 'unit',
          invoiceId: inv.id,
          invoiceNumber: inv.invoice_number,
        });
        items.set(norm, arr);
      }
    }

    return Array.from(items.values())
      .filter((arr) => arr.length >= 2)
      .slice(0, 6)
      .map((arr) => {
        const prices = arr.map((a) => a.unitPrice);
        return {
          label: arr[0].itemName,
          currency: arr[0].currency,
          min: Math.min(...prices),
          max: Math.max(...prices),
          entries: arr,
        };
      });
  }, [invoices, currencyFilter]);

  const selectedSupplier = suppliers.find((s) => s.key === selectedSupplierKey) || null;

  async function runAnalysis() {
    if (!authenticated) {
      onRequireAuth();
      return;
    }
    setAnalysing(true);
    try {
      const res = await api.analyseSuppliers(
        productFocus.trim() || undefined,
        invoices
      );
      setAnalysisText(res.message);
      setAnalysisEngine(res.engine);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Supplier analysis failed');
    } finally {
      setAnalysing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">
            Supplier intelligence
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Instant spend concentration, unit-price comparisons, and AI procurement insights across{' '}
            {suppliers.length} supplier ledger(s).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            type="text"
            value={productFocus}
            onChange={(e) => setProductFocus(e.target.value)}
            placeholder="Optional item focus (e.g. Steel)"
            className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 w-48"
          />
          <button
            type="button"
            disabled={analysing || invoices.length === 0}
            onClick={() => void runAnalysis()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{analysing ? 'Analysing…' : 'Run AI Spend Analysis'}</span>
          </button>
        </div>
      </div>

      {analysisText && (
        <section className="bg-white border border-emerald-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-display text-sm font-bold text-slate-900">
              Gemini AI supplier insights
            </h2>
            {analysisEngine && (
              <span className="text-xs text-slate-500">Engine: {analysisEngine}</span>
            )}
          </div>
          <div className="text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
            {analysisText}
          </div>
        </section>
      )}

      {/* Search & Currency Filter */}
      {invoices.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative flex-1 max-w-xs">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by supplier or item..."
                className="w-full pl-9 pr-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
              />
            </div>

            {currencies.length > 1 && (
              <select
                value={currencyFilter}
                onChange={(e) => setCurrencyFilter(e.target.value)}
                className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
              >
                <option value="">All currencies</option>
                {currencies.map((cur) => (
                  <option key={cur} value={cur}>
                    {cur}
                  </option>
                ))}
              </select>
            )}
          </div>

          <p className="text-xs text-slate-500">
            Click any supplier row to inspect its invoices
          </p>
        </div>
      )}

      {/* Suppliers Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Supplier</th>
                <th className="py-3 px-4">Currency</th>
                <th className="py-3 px-4 text-right">Invoices</th>
                <th className="py-3 px-4 text-right">Total spend</th>
                <th className="py-3 px-4 text-right">Avg invoice</th>
                <th className="py-3 px-4 text-right">Share</th>
                <th className="py-3 px-4 text-right">Flagged</th>
                <th className="py-3 px-4">Items / Categories</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {suppliers.map((sup) => {
                const curTotal = currencyTotals.get(sup.currency) || 1;
                const isSelected = selectedSupplierKey === sup.key;
                return (
                  <tr
                    key={sup.key}
                    onClick={() =>
                      setSelectedSupplierKey(isSelected ? null : sup.key)
                    }
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-emerald-50/60' : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-3.5 px-4 font-semibold text-slate-900">
                      {sup.name}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-slate-600">
                      {sup.currency}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                      {sup.count}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-semibold tabular-nums text-slate-950">
                      {formatMoney(sup.total, sup.currency)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-600">
                      {formatMoney(sup.total / sup.count, sup.currency)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-600">
                      {((sup.total / curTotal) * 100).toFixed(1)}%
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums">
                      <span
                        className={
                          sup.flagged > 0 ? 'font-semibold text-amber-700' : 'text-slate-400'
                        }
                      >
                        {sup.flagged}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 max-w-xs truncate">
                      {Array.from(sup.items).join(', ') || '—'}
                    </td>
                  </tr>
                );
              })}
              {suppliers.length === 0 && (
                <tr>
                  <td colSpan={8} className="py-12 px-6 text-center text-slate-500">
                    {invoices.length === 0 ? (
                      <div className="space-y-3 max-w-md mx-auto">
                        <p className="text-sm font-semibold text-slate-900">
                          No suppliers in your live workspace yet
                        </p>
                        <p className="text-xs text-slate-500">
                          Upload an invoice or load sample invoices to compare supplier spend and
                          unit pricing.
                        </p>
                        <div className="flex flex-wrap justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => onNavigate('upload')}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                          >
                            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Upload Photo / PDF</span>
                          </button>
                          {authenticated && (
                            <button
                              type="button"
                              onClick={() => void onLoadSample()}
                              className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                            >
                              Load Sample Invoices
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <span>No matching suppliers found.</span>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Selected Supplier Drill-down */}
      {selectedSupplier && (
        <section className="bg-white border border-emerald-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-slate-900">
              Invoices from {selectedSupplier.name} ({selectedSupplier.currency})
            </h2>
            <button
              type="button"
              onClick={() => setSelectedSupplierKey(null)}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              Close
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {selectedSupplier.invoices.map((inv) => (
              <button
                key={inv.id}
                type="button"
                onClick={() => onOpenInvoice(inv.id)}
                className="text-left p-3 rounded-lg border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50/40 transition-colors"
              >
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span className="font-mono text-emerald-700">{inv.invoice_number}</span>
                  <span className="font-mono text-slate-900">
                    {formatMoney(inv.financials?.grand_total, inv.currency)}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  {inv.invoice_date} · {inv.audit?.status} · {inv.payment?.status}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Instant Unit Price Comparison */}
      {itemComparisons.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h2 className="font-display text-sm font-bold text-slate-900">
              Unit-price variance across invoices
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Items appearing across multiple records. Verify matching specifications and tax rules
              before flagging overcharges.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {itemComparisons.map((cmp) => (
              <div
                key={cmp.label}
                className="border border-slate-200 rounded-lg p-3.5 space-y-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <strong className="text-slate-900 truncate">{cmp.label}</strong>
                  <span className="font-mono text-[11px] text-slate-600 shrink-0">
                    {formatMoney(cmp.min, cmp.currency)} – {formatMoney(cmp.max, cmp.currency)}
                  </span>
                </div>
                <div className="space-y-1">
                  {cmp.entries.slice(0, 4).map((e, idx) => (
                    <button
                      key={`${e.invoiceId}-${idx}`}
                      type="button"
                      onClick={() => onOpenInvoice(e.invoiceId)}
                      className="w-full flex items-center justify-between text-[11px] text-slate-600 hover:text-emerald-700 py-0.5"
                    >
                      <span className="truncate">
                        {e.supplier} ({e.invoiceNumber})
                      </span>
                      <span className="font-mono font-semibold text-slate-900 shrink-0">
                        {formatMoney(e.unitPrice, e.currency)} / {e.unit}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
