import { useState } from 'react';
import { Download, FileText, Printer } from 'lucide-react';
import { api } from '../api';

interface ReportsViewProps {
  onToast: (msg: string) => void;
}

const REPORT_TYPES = [
  'Monthly expense report',
  'Supplier comparison',
  'Financial leakage',
  'GST summary',
  'Purchase report',
  'Executive summary',
] as const;

export function ReportsView({ onToast }: ReportsViewProps) {
  const [reportType, setReportType] = useState<string>(REPORT_TYPES[0]);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [generating, setGenerating] = useState(false);
  const [markdown, setMarkdown] = useState('');

  async function handleGenerate() {
    setGenerating(true);
    try {
      const res = await api.generateReport({
        type: reportType,
        date_from: dateFrom,
        date_to: dateTo,
      });
      setMarkdown(res.markdown);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Report generation failed');
    } finally {
      setGenerating(false);
    }
  }

  function handleDownload() {
    if (!markdown) {
      onToast('Generate a report first');
      return;
    }
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `auditguard-${reportType.toLowerCase().replaceAll(' ', '-')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">
          Reports
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Generate deterministic financial summaries from your workspace invoices.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5 no-print">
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

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <FileText className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{generating ? 'Generating…' : 'Generate Report'}</span>
          </button>

          <button
            type="button"
            onClick={handleDownload}
            disabled={!markdown}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Download Markdown</span>
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            disabled={!markdown}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 disabled:opacity-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Print</span>
          </button>
        </div>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl p-6">
        {markdown ? (
          <pre className="font-mono text-xs text-slate-800 whitespace-pre-wrap leading-relaxed">
            {markdown}
          </pre>
        ) : (
          <div className="py-12 text-center text-sm text-slate-500">
            Select a report type and click Generate Report to view results.
          </div>
        )}
      </section>
    </div>
  );
}
