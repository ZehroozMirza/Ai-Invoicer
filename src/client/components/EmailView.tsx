import { useEffect, useState } from 'react';
import { Mail, RefreshCw } from 'lucide-react';
import { api } from '../api';
import type { HealthStatus } from '../types';

interface EmailViewProps {
  health: HealthStatus | null;
  onSynced: () => Promise<void>;
  onToast: (msg: string) => void;
}

export function EmailView({ health, onSynced, onToast }: EmailViewProps) {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [maxEmails, setMaxEmails] = useState(20);
  const [unreadOnly, setUnreadOnly] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [history, setHistory] = useState<
    Array<{
      id: string;
      timestamp: string;
      status: 'success' | 'error';
      imported: number;
      message: string;
    }>
  >([]);

  async function loadHistory() {
    try {
      const data = await api.getEmailHistory();
      setHistory(data.history || []);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    void loadHistory();
  }, []);

  async function handleSync() {
    setSyncing(true);
    try {
      const res = await api.syncEmail({
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
        max_emails: maxEmails,
        unread_only: unreadOnly,
      });
      await onSynced();
      await loadHistory();
      onToast(`Synced ${res.imported} invoice(s) from email`);
    } catch (err) {
      await loadHistory();
      onToast(err instanceof Error ? err.message : 'Email sync failed');
    } finally {
      setSyncing(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">
          Email automation
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Collect invoice attachments from your authorised inbox through n8n.
        </p>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-3 p-4 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
          <Mail className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="font-semibold text-slate-900">
              n8n Gmail workflow:{' '}
              {health?.n8n_email_configured ? 'Configured' : 'Not configured'}
            </p>
            <p className="text-slate-600 mt-1">
              {health?.n8n_email_configured
                ? 'Ready to trigger N8N_EMAIL_FETCH_WEBHOOK with signed workspace credentials.'
                : 'Set N8N_EMAIL_FETCH_WEBHOOK and N8N_WEBHOOK_SECRET in your server environment to enable automated Gmail invoice polling.'}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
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
          <label className="text-xs font-medium text-slate-700">
            Maximum emails
            <select
              value={maxEmails}
              onChange={(e) => setMaxEmails(Number(e.target.value))}
              className="mt-1.5 w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg"
            >
              <option value={20}>20 emails</option>
              <option value={50}>50 emails</option>
              <option value={100}>100 emails</option>
            </select>
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(e) => setUnreadOnly(e.target.checked)}
              className="rounded border-slate-300 text-emerald-600"
            />
            <span>Fetch unread messages only</span>
          </label>

          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSync()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
            <span>{syncing ? 'Syncing…' : 'Sync Invoices Now'}</span>
          </button>
        </div>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="font-display text-base font-bold text-slate-900 mb-4">
          Import history
        </h2>
        {history.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">
            No email sync runs recorded in this session yet.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 text-xs">
            {history.map((h) => (
              <div key={h.id} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="font-medium text-slate-900">{h.message}</p>
                  <p className="text-slate-500 font-mono mt-0.5">{h.timestamp}</p>
                </div>
                <span
                  className={`font-semibold ${
                    h.status === 'success' ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {h.status === 'success' ? `${h.imported} imported` : 'Failed'}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
