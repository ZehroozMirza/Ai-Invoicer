import { useState, type FormEvent } from 'react';
import { KeyRound, Lock, ShieldCheck, X } from 'lucide-react';
import { api, setAuthToken } from '../api';
import type { AuthStatus } from '../types';

interface AuthModalProps {
  open: boolean;
  authStatus: AuthStatus | null;
  onClose: () => void;
  onAuthenticated: (next: AuthStatus) => void;
  onToast: (msg: string) => void;
}

export function AuthModal({
  open,
  authStatus,
  onClose,
  onAuthenticated,
  onToast,
}: AuthModalProps) {
  const setupRequired = Boolean(authStatus?.setupRequired);
  const [username, setUsername] = useState(authStatus?.configuredUsername || 'owner');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = setupRequired
        ? await api.claimAdmin({ username: username.trim() || 'owner', password })
        : await api.login({ username: username.trim(), password });

      setAuthToken(res.token);
      onAuthenticated({
        authenticated: true,
        username: res.username,
        setupRequired: false,
        configuredUsername: res.username,
      });
      setPassword('');
      onToast(
        setupRequired
          ? `Workspace unlocked as ${res.username}`
          : `Signed in as ${res.username}`
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="relative z-10 w-full max-w-sm bg-white border border-slate-200 rounded-xl shadow-xl p-6 space-y-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700 shrink-0">
              {setupRequired ? (
                <KeyRound className="w-4 h-4" aria-hidden="true" />
              ) : (
                <Lock className="w-4 h-4" aria-hidden="true" />
              )}
            </div>
            <div>
              <h2
                id="auth-modal-title"
                className="font-display text-base font-bold text-slate-950"
              >
                {setupRequired ? 'Create workspace passcode' : 'Sign in to workspace'}
              </h2>
              <p className="text-xs text-slate-500">
                {setupRequired
                  ? 'First-run setup to unlock uploads & AI'
                  : 'Unlock Gemini photo scanning, AI Chat & edits'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-700 rounded"
            aria-label="Close sign in dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 leading-relaxed">
          {setupRequired
            ? 'Preview mode displays sample mock invoices. Set a passcode once to switch to your clean live workspace with Gemini AI photo scanning, AI Chat, and editing.'
            : 'Preview mode displays sample mock invoices. Sign in to switch to your clean live workspace for uploads, AI Chat, and reports.'}
        </p>

        {error && (
          <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5 text-xs">
          <label className="block font-medium text-slate-700">
            Username
            <input
              type="text"
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 focus:bg-white"
            />
          </label>

          <label className="block font-medium text-slate-700">
            {setupRequired ? 'Choose passcode (min 4 characters)' : 'Passcode'}
            <input
              type="password"
              required
              minLength={setupRequired ? 4 : 1}
              autoComplete={setupRequired ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter passcode"
              className="mt-1 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 focus:bg-white"
            />
          </label>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              Continue preview
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors"
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {submitting
                  ? 'Verifying…'
                  : setupRequired
                    ? 'Set Passcode & Unlock'
                    : 'Sign In'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
