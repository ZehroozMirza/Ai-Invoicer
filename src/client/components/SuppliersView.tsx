import { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { api, formatMoney } from '../api';
import type { InvoiceRecord } from '../types';

interface SuppliersViewProps {
  invoices: InvoiceRecord[];
  authenticated: boolean;
  onRequireAuth: () => void;
  onToast: (msg: string) => void;
}

export function SuppliersView({
  invoices,
  authenticated,
  onRequireAuth,
  onToast,
}: SuppliersViewProps) {
  const [analysing, setAnalysing] = useState(false);
  const [analysisText, setAnalysisText] = useState<string | null>(null);
  const [analysisEngine, setAnalysisEngine] = useState<string | null>(null);

  const suppliers = useMemo(() => {
    const map = new Map<
      string,
      { name: string; count: number; total: number; flagged: number; items: Set<string> }
    >();
    for (const inv of invoices) {
      const name = inv.supplier?.name || 'Unknown';
      const entry = map.get(name) || {
        name,
        count: 0,
        total: 0,
        flagged: 0,
        items: new Set<string>(),
      };
      entry.count += 1;
      entry.total += Number(inv.financials?.grand_total || 0);
      if (inv.audit?.status !== 'verified') entry.flagged += 1;
      for (const item of inv.items || []) {
        if (item.name) entry.items.add(item.name);
      }
      map.set(name, entry);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [invoices]);

  const grandTotal = suppliers.reduce((s, r) => s + r.total, 0) || 1;

  async function runAnalysis() {
    if (!authenticated) {
      onRequireAuth();
      return;
    }
    setAnalysing(true);
    try {
      const res = await api.analyseSuppliers();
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
            Spend concentration and average invoice value across {suppliers.length} suppliers.
          </p>
        </div>

        <button
          type="button"
          disabled={analysing || invoices.length === 0}
          onClick={() => void runAnalysis()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{analysing ? 'Analysing Suppliers…' : 'Run AI Spend Analysis'}</span>
        </button>
      </div>

      <p className="text-xs text-slate-600 bg-slate-100 border border-slate-200 rounded-lg px-4 py-3">
        Price comparisons require compatible product specifications, units, quantities, and tax
        treatment. Total spend does not imply overcharging.
      </p>

      {analysisText && (
        <section className="bg-white border border-emerald-200 rounded-xl p-5">
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-display text-sm font-bold text-slate-900">
              Supplier spend insights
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

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Supplier</th>
                <th className="py-3 px-4 text-right">Invoices</th>
                <th className="py-3 px-4 text-right">Total spend</th>
                <th className="py-3 px-4 text-right">Avg invoice</th>
                <th className="py-3 px-4 text-right">Share</th>
                <th className="py-3 px-4 text-right">Flagged</th>
                <th className="py-3 px-4">Categories</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {suppliers.map((sup) => (
                <tr key={sup.name} className="hover:bg-slate-50">
                  <td className="py-3.5 px-4 font-semibold text-slate-900">{sup.name}</td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700">
                    {sup.count}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono font-semibold tabular-nums text-slate-950">
                    {formatMoney(sup.total)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-600">
                    {formatMoney(sup.total / sup.count)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-600">
                    {((sup.total / grandTotal) * 100).toFixed(1)}%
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
              ))}
              {suppliers.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-500">
                    No suppliers recorded yet.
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
