import { useEffect, useState } from 'react';
import {
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  MinusCircle,
  Sparkles,
} from 'lucide-react';
import { api } from '../api';
import type { HealthStatus, N8nStatusResponse, N8nTestResult } from '../types';

interface SettingsViewProps {
  health: HealthStatus | null;
  onToast: (msg: string) => void;
}

export function SettingsView({ health, onToast }: SettingsViewProps) {
  const n8nEnabled = Boolean(health?.n8n_enabled);
  const [n8nStatus, setN8nStatus] = useState<N8nStatusResponse | null>(null);
  const [testResults, setTestResults] = useState<N8nTestResult[] | null>(null);
  const [apiCheck, setApiCheck] = useState<{
    status: 'connected' | 'unreachable' | 'not_configured';
    message: string;
    workflowCount?: number;
  } | null>(null);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (!n8nEnabled) return;
    void api
      .getN8nStatus()
      .then(setN8nStatus)
      .catch(() => {});
  }, [n8nEnabled]);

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
          {n8nEnabled ? 'Integrations & n8n status' : 'AI & workspace status'}
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          {n8nEnabled
            ? 'Inspect server runtime health, Gemini AI readiness, and n8n webhook connectivity.'
            : 'Inspect built-in Gemini AI readiness for invoice photo scanning, AI chat, and workspace diagnostics.'}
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
              ['Gemini AI', health?.ai || '—'],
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
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="w-4 h-4 text-emerald-600" aria-hidden="true" />
            <h2 className="font-display text-base font-bold text-slate-900">
              Active Gemini AI capabilities
            </h2>
          </div>
          <dl className="divide-y divide-slate-100 text-xs">
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">Invoice photo &amp; PDF extraction</dt>
              <dd
                className={`font-semibold ${
                  health?.gemini_configured ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {health?.gemini_configured ? 'Ready' : 'Needs GEMINI_API_KEY'}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">AI Chat &amp; photo Q&amp;A</dt>
              <dd
                className={`font-semibold ${
                  health?.gemini_configured ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {health?.gemini_configured ? 'Ready' : 'Needs GEMINI_API_KEY'}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">Supplier spend analysis</dt>
              <dd
                className={`font-semibold ${
                  health?.gemini_configured ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {health?.gemini_configured ? 'Ready' : 'Needs GEMINI_API_KEY'}
              </dd>
            </div>
            <div className="py-2.5 flex justify-between gap-4">
              <dt className="text-slate-500">n8n workflow automation</dt>
              <dd className="font-mono text-slate-600">
                {n8nEnabled ? 'Enabled' : 'Turned off'}
              </dd>
            </div>
          </dl>
          <p className="text-[11px] text-slate-500 mt-3">
            API credentials are read strictly on the server from environment secrets and are never
            exposed to the browser.
          </p>
        </section>
      </div>

      {/* Optional n8n Workflow Endpoints Matrix (shown only when N8N_ENABLED=true) */}
      {n8nEnabled && (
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
                {apiCheck && (
                  <tr>
                    <td className="py-3.5 px-4 font-semibold text-slate-900">n8n REST API</td>
                    <td className="py-3.5 px-4 font-mono text-slate-600">N8N_API_KEY</td>
                    <td className="py-3.5 px-4 font-mono text-slate-600">—</td>
                    <td className="py-3.5 px-4 font-medium">{apiCheck.status}</td>
                    <td className="py-3.5 px-4 text-slate-600">{apiCheck.message}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
