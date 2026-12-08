import { useEffect, useState } from 'react';
import { RefreshCw, CheckCircle2, AlertTriangle, XCircle, MinusCircle } from 'lucide-react';
import { api } from '../api';
import type { HealthStatus, N8nStatusResponse, N8nTestResult } from '../types';

interface SettingsViewProps {
  health: HealthStatus | null;
  onToast: (msg: string) => void;
}

export function SettingsView({ health, onToast }: SettingsViewProps) {
  const [n8nStatus, setN8nStatus] = useState<N8nStatusResponse | null>(null);
  const [testResults, setTestResults] = useState<N8nTestResult[] | null>(null);
  const [apiCheck, setApiCheck] = useState<{
    status: 'connected' | 'unreachable' | 'not_configured';
    message: string;
    workflowCount?: number;
  } | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    void api
      .getN8nStatus()
      .then(setN8nStatus)
      .catch(() => {});
  }, []);

  async function runConnectionTest() {
    setTesting(true);
    try {
      const res = await api.testN8n();
      setTestResults(res.results);
      setApiCheck(res.apiCheck || null);
      onToast(
        `n8n check finished: ${res.summary.connected} of ${res.summary.configured} configured endpoint(s) reachable`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Connection test failed');
    } finally {
      setTesting(false);
    }
  }

  function renderTestBadge(status: N8nTestResult['status']) {
    if (status === 'connected' || status === 'reachable') {
      return (
        <span className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold whitespace-nowrap">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{status === 'connected' ? 'Connected' : 'Reachable'}</span>
        </span>
      );
    }
    if (status === 'unreachable' || status === 'invalid_url') {
      return (
        <span className="inline-flex items-center gap-1.5 text-rose-700 font-semibold whitespace-nowrap">
          <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{status === 'invalid_url' ? 'Invalid URL' : 'Unreachable'}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-slate-500 whitespace-nowrap">
        <MinusCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Not configured</span>
      </span>
    );
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">
          Integrations &amp; n8n status
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Inspect server runtime health, Gemini AI readiness, and n8n webhook connectivity.
        </p>
      </div>

      {/* System Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="font-display text-base font-bold text-slate-900 mb-3">
            Workspace &amp; AI runtime
          </h2>
          <dl className="divide-y divide-slate-100 text-xs">
            {[
              ['Backend status', health?.backend || 'Checking…'],
              ['Workspace mode', health?.mode || '—'],
              ['Storage engine', health?.database || '—'],
              ['Built-in Gemini AI', health?.ai || '—'],
              ['Max upload size', `${health?.max_upload_mb ?? 20} MB`],
            ].map(([label, val]) => (
              <div key={String(label)} className="py-2.5 flex justify-between gap-4">
                <dt className="text-slate-500">{label}</dt>
                <dd className="font-mono font-medium text-slate-900">{val}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="font-display text-base font-bold text-slate-900 mb-3">
            n8n security posture
          </h2>
          <dl className="divide-y divide-slate-100 text-xs">
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">N8N_BASE_URL</dt>
              <dd className="font-mono font-medium text-slate-900">
                {n8nStatus?.baseUrlConfigured ? 'Configured' : 'Not set'}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">N8N_WEBHOOK_SECRET</dt>
              <dd className="font-mono font-medium text-slate-900">
                {n8nStatus?.secretConfigured ? 'Configured (header signed)' : 'Not set'}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">N8N_API_KEY</dt>
              <dd className="font-mono font-medium text-slate-900">
                {n8nStatus?.apiKeyConfigured ? 'Configured (header + API auth)' : 'Not set'}
              </dd>
            </div>
            {apiCheck && (
              <div className="py-2.5 flex justify-between gap-4">
                <dt className="text-slate-500">Instance API probe</dt>
                <dd
                  className={`font-medium text-right ${
                    apiCheck.status === 'connected'
                      ? 'text-emerald-700'
                      : apiCheck.status === 'unreachable'
                        ? 'text-rose-700'
                        : 'text-slate-500'
                  }`}
                >
                  {apiCheck.message}
                </dd>
              </div>
            )}
          </dl>
          <p className="text-[11px] text-slate-500 mt-3">
            Webhook URLs, API keys, and secrets are read strictly on the server from environment
            variables and are never exposed to the browser.
          </p>
        </section>
      </div>

      {/* n8n Workflow Endpoints Matrix */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-slate-900">
              n8n workflow endpoints
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Server-side probes verify network reachability without triggering invoice writes.
            </p>
          </div>
          <button
            type="button"
            disabled={testing}
            onClick={() => void runConnectionTest()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${testing ? 'animate-spin' : ''}`} />
            <span>{testing ? 'Testing Webhooks…' : 'Test n8n Connections'}</span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                <th className="py-3 px-4">Workflow</th>
                <th className="py-3 px-4">Environment Variable</th>
                <th className="py-3 px-4">Host</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Probe Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {(n8nStatus?.workflows || []).map((wf) => {
                const probe = testResults?.find((t) => t.key === wf.key);
                return (
                  <tr key={wf.key}>
                    <td className="py-3.5 px-4 font-semibold text-slate-900">{wf.label}</td>
                    <td className="py-3.5 px-4 font-mono text-slate-600">{wf.envVar}</td>
                    <td className="py-3.5 px-4 font-mono text-slate-600">
                      {wf.host || '—'}
                    </td>
                    <td className="py-3.5 px-4">
                      {probe ? (
                        renderTestBadge(probe.status)
                      ) : wf.configured && wf.validUrl ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 font-medium whitespace-nowrap">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Configured</span>
                        </span>
                      ) : wf.configured ? (
                        <span className="inline-flex items-center gap-1.5 text-amber-700 font-medium whitespace-nowrap">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                          <span>Invalid URL</span>
                        </span>
                      ) : (
                        <span className="text-slate-400">Not configured</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 text-slate-600">
                      {probe ? probe.message : 'Click "Test n8n Connections" to verify'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
