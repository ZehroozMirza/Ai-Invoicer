import { useCallback, useEffect, useState } from 'react';
import { Copy, Download, FileCode2, FileText, Printer, Table2 } from 'lucide-react';
import { api, formatMoney } from '../api';
import type { InvoiceRecord } from '../types';

interface ReportsViewProps {
  invoices: InvoiceRecord[];
  onToast: (msg: string) => void;
}

const REPORT_TYPES = [
  'Executive summary',
  'Monthly expense report',
  'Supplier comparison',
  'Financial leakage',
  'GST summary',
  'Purchase report',
] as const;

interface ReportPayload {
  title: string;
  markdown: string;
  isLive: boolean;
  summary?: {
    invoiceCount: number;
    flaggedCount: number;
    paidCount: number;
    pendingCount: number;
    currencies: Array<{
      currency: string;
      count: number;
      total: number;
      tax: number;
      potentialLoss: number;
    }>;
  };
  columns: string[];
  rows: string[][];
}

export function ReportsView({ invoices, onToast }: ReportsViewProps) {
  const [reportType, setReportType] = useState<string>(REPORT_TYPES[0]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [generating, setGenerating] = useState(false);
  const [viewMode, setViewMode] = useState<'table' | 'markdown'>('table');
  const [report, setReport] = useState<ReportPayload | null>(null);

  const runGenerate = useCallback(
    async (silent = false) => {
      if (dateFrom && dateTo && dateFrom > dateTo) {
        if (!silent) onToast('From date cannot be after To date');
        return;
      }
      setGenerating(true);
      try {
        const res = await api.generateReport({
          type: reportType,
          date_from: dateFrom,
          date_to: dateTo,
          invoices,
        });
        setReport({
          title: res.title,
          markdown: res.markdown,
          isLive: Boolean(res.is_live),
          summary: res.summary,
          columns: res.columns || [],
          rows: res.rows || [],
        });
      } catch (err) {
        if (!silent) {
          onToast(err instanceof Error ? err.message : 'Report generation failed');
        }
      } finally {
        setGenerating(false);
      }
    },
    [reportType, dateFrom, dateTo, onToast]
  );

  // Automatically keep the report fresh whenever parameters or workspace invoices change
  useEffect(() => {
    void runGenerate(true);
  }, [runGenerate, invoices.length]);

  function handleDownload() {
    if (!report?.markdown) {
      onToast('Generate a report first');
      return;
    }
    const blob = new Blob([report.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auditguard-${reportType.toLowerCase().replaceAll(' ', '-')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleDownloadCsv() {
    if (!report || !report.columns.length) return;
    const csv = [report.columns, ...report.rows]
      .map((cols) => cols.map((c) => `"${String(c).replaceAll('"', '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auditguard-${reportType.toLowerCase().replaceAll(' ', '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleCopy() {
    if (!report?.markdown) return;
    try {
      await navigator.clipboard.writeText(report.markdown);
      onToast('Report Markdown copied to clipboard');
    } catch {
      onToast('Could not copy to clipboard');
    }
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">
          Reports
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Instant financial, GST, supplier, and audit leakage reports generated directly from your{' '}
          {report?.isLive ? 'live workspace' : 'preview dataset'}.
        </p>
      </div>

      {/* Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 no-print">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="text-xs font-medium text-slate-700">
            Report type
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              className="mt-1.5 w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            >
              {REPORT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium text-slate-700">
            From date
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="mt-1.5 w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            />
          </label>
          <label className="text-xs font-medium text-slate-700">
            To date
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="mt-1.5 w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={generating}
              onClick={() => void runGenerate(false)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{generating ? 'Refreshing…' : 'Refresh Report'}</span>
            </button>

            <button
              type="button"
              onClick={handleDownload}
              disabled={!report?.markdown}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Download .md</span>
            </button>

            {report && report.rows.length > 0 && (
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export CSV</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleCopy()}
              disabled={!report?.markdown}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Copy</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              disabled={!report?.markdown}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Print</span>
            </button>
          </div>

          <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium ${
                viewMode === 'table'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Structured</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('markdown')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md font-medium ${
                viewMode === 'markdown'
                  ? 'bg-white text-slate-950 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileCode2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Markdown</span>
            </button>
          </div>
        </div>
      </div>

      {/* Report Output */}
      {report && viewMode === 'table' && (
        <div className="space-y-5">
          {report.summary && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs text-slate-500">Invoices in scope</p>
                <p className="font-display text-2xl font-bold text-slate-950 tabular-nums mt-1">
                  {report.summary.invoiceCount}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {report.summary.paidCount} paid · {report.summary.pendingCount} pending
                </p>
              </div>
              <div className="bg-white border border-slate-200 rounded-xl p-4">
                <p className="text-xs text-slate-500">Flagged exceptions</p>
                <p className="font-display text-2xl font-bold text-amber-700 tabular-nums mt-1">
                  {report.summary.flaggedCount}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">Requires confirmation</p>
              </div>
              {report.summary.currencies.slice(0, 2).map((c) => (
                <div key={c.currency} className="bg-white border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">{c.currency} Recorded spend</p>
                  <p className="font-display text-2xl font-bold text-slate-950 tabular-nums mt-1">
                    {formatMoney(c.total, c.currency)}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Tax {formatMoney(c.tax, c.currency)}
                  </p>
                </div>
              ))}
            </div>
          )}

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-slate-900">
                {report.title}
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {report.rows.length} row(s)
              </span>
            </div>

            {report.columns.length > 0 && report.rows.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                      {report.columns.map((col) => (
                        <th key={col} className="py-3 px-4 whitespace-nowrap">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {report.rows.map((row, rIdx) => (
                      <tr key={rIdx} className="hover:bg-slate-50">
                        {row.map((cell, cIdx) => (
                          <td
                            key={cIdx}
                            className={`py-3 px-4 ${
                              cIdx === 0
                                ? 'font-semibold text-slate-900 whitespace-nowrap'
                                : 'text-slate-700'
                            }`}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-12 text-center text-sm text-slate-500">
                {report.summary?.invoiceCount === 0
                  ? 'No invoices in this workspace or date range yet.'
                  : 'No line rows for this selection.'}
              </div>
            )}
          </section>
        </div>
      )}

      {report && viewMode === 'markdown' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <pre className="font-mono text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
            {report.markdown}
          </pre>
        </section>
      )}
    </div>
  );
}
