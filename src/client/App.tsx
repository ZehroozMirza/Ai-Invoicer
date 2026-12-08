import { useCallback, useEffect, useState } from 'react';
import {
  LayoutGrid,
  Inbox,
  Upload,
  Mail,
  MessageSquareText,
  Building2,
  ShieldAlert,
  FileBarChart2,
  SlidersHorizontal,
  Menu,
  X,
  Sparkles,
  LogIn,
  LogOut,
  ShieldCheck,
} from 'lucide-react';
import { api, setAuthToken } from './api';
import type {
  AuthStatus,
  ChatMessage,
  HealthStatus,
  InvoiceRecord,
  WorkspaceView,
} from './types';
import { LandingPage } from './components/LandingPage';
import { DashboardView } from './components/DashboardView';
import { InvoicesView } from './components/InvoicesView';
import { InvoiceDetailView } from './components/InvoiceDetailView';
import { UploadView } from './components/UploadView';
import { EmailView } from './components/EmailView';
import { ChatPanel } from './components/ChatPanel';
import { SuppliersView } from './components/SuppliersView';
import { AuditView } from './components/AuditView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { AuthModal } from './components/AuthModal';

const NAV_ITEMS: Array<{
  id: WorkspaceView;
  label: string;
  group: 'workspace' | 'intelligence';
  Icon: typeof LayoutGrid;
}> = [
  { id: 'dashboard', label: 'Overview', group: 'workspace', Icon: LayoutGrid },
  { id: 'invoices', label: 'Invoice inbox', group: 'workspace', Icon: Inbox },
  { id: 'upload', label: 'Upload invoice', group: 'workspace', Icon: Upload },
  { id: 'email', label: 'Email automation', group: 'workspace', Icon: Mail },
  { id: 'chat', label: 'AI assistant', group: 'intelligence', Icon: MessageSquareText },
  { id: 'suppliers', label: 'Suppliers', group: 'intelligence', Icon: Building2 },
  { id: 'audit', label: 'Financial audit', group: 'intelligence', Icon: ShieldAlert },
  { id: 'reports', label: 'Reports', group: 'intelligence', Icon: FileBarChart2 },
  { id: 'settings', label: 'Integrations & n8n', group: 'intelligence', Icon: SlidersHorizontal },
];

function parseHash(): { showLanding: boolean; view: WorkspaceView; invoiceId: string | null } {
  const raw = window.location.hash.replace(/^#/, '');
  if (!raw || raw === 'landing') {
    return { showLanding: true, view: 'dashboard', invoiceId: null };
  }
  if (raw.startsWith('report/')) {
    return {
      showLanding: false,
      view: 'detail',
      invoiceId: decodeURIComponent(raw.slice(7)),
    };
  }
  const match = NAV_ITEMS.find((n) => n.id === raw);
  return {
    showLanding: false,
    view: match ? match.id : 'dashboard',
    invoiceId: null,
  };
}

export function App() {
  const initial = parseHash();
  const [showLanding, setShowLanding] = useState(initial.showLanding);
  const [view, setView] = useState<WorkspaceView>(initial.view);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(
    initial.invoiceId
  );

  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [chatDrawerOpen, setChatDrawerOpen] = useState(false);

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Hello! I am AuditGuard AI. Ask me about your invoice totals, GST breakdown, duplicate numbers, supplier spending, or audit discrepancies.',
      suggested_questions: [
        'How much did my business spend in total?',
        'Which invoices have audit warnings or calculation errors?',
        'Show all duplicate invoice numbers.',
      ],
    },
  ]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = window.setTimeout(() => setToastMsg(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toastMsg]);

const LIVE_CACHE_KEY = 'auditguard_live_invoices_v1';

function readCachedLiveInvoices(): InvoiceRecord[] {
  try {
    const raw = window.localStorage.getItem(LIVE_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as InvoiceRecord[]) : [];
  } catch {
    return [];
  }
}

function writeCachedLiveInvoices(records: InvoiceRecord[]): void {
  try {
    window.localStorage.setItem(LIVE_CACHE_KEY, JSON.stringify(records));
  } catch {
    // Ignore storage quota errors
  }
}

  const refreshData = useCallback(async () => {
    try {
      const [h, inv, auth] = await Promise.all([
        api.getHealth(),
        api.getInvoices(),
        api.getAuthStatus(),
      ]);
      setHealth(h);
      setAuthStatus(auth);

      let nextInvoices = inv.invoices || [];
      if (auth.authenticated) {
        if (nextInvoices.length === 0) {
          const cached = readCachedLiveInvoices();
          if (cached.length > 0) {
            const synced = await api.syncWorkspace(cached);
            nextInvoices = synced.invoices || cached;
          }
        } else {
          writeCachedLiveInvoices(nextInvoices);
        }
      }
      setInvoices(nextInvoices);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not load workspace');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  useEffect(() => {
    if (authStatus?.authenticated) {
      writeCachedLiveInvoices(invoices);
    }
  }, [authStatus?.authenticated, invoices]);

  function handleSignOut() {
    setAuthToken(null);
    setAuthStatus((prev) =>
      prev
        ? { ...prev, authenticated: false, username: null }
        : {
            authenticated: false,
            username: null,
            setupRequired: false,
            configured: true,
            configuredUsername: 'owner',
          }
    );
    void refreshData();
    showToast('Signed out · Viewing preview mock data');
  }

  async function handleLoadSample() {
    try {
      const res = await api.loadSampleWorkspace();
      const next = res.invoices || [];
      setInvoices(next);
      writeCachedLiveInvoices(next);
      showToast(`Loaded ${res.count} sample invoices into your workspace`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not load sample invoices');
    }
  }

  async function handleClearWorkspace() {
    try {
      await api.clearWorkspace();
      setInvoices([]);
      writeCachedLiveInvoices([]);
      showToast('Workspace cleared');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not clear workspace');
    }
  }

  useEffect(() => {
    const onHash = () => {
      const next = parseHash();
      setShowLanding(next.showLanding);
      setView(next.view);
      setSelectedInvoiceId(next.invoiceId);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  function navigate(nextView: WorkspaceView) {
    setShowLanding(false);
    setView(nextView);
    setSelectedInvoiceId(null);
    setMobileMenuOpen(false);
    window.location.hash = nextView;
  }

  function openInvoice(id: string) {
    setShowLanding(false);
    setSelectedInvoiceId(id);
    setView('detail');
    setChatDrawerOpen(false);
    setMobileMenuOpen(false);
    window.location.hash = `report/${encodeURIComponent(id)}`;
  }

  function openFromLanding(initialView: 'dashboard' | 'chat' | 'upload' = 'dashboard') {
    navigate(initialView);
  }

  if (showLanding) {
    return <LandingPage onOpenWorkspace={openFromLanding} />;
  }

  const n8nEnabled = Boolean(health?.n8n_enabled);
  const visibleNavItems = NAV_ITEMS.filter(
    (item) => n8nEnabled || item.id !== 'email'
  ).map((item) =>
    !n8nEnabled && item.id === 'settings'
      ? { ...item, label: 'AI & workspace' }
      : item
  );

  const activeNav = visibleNavItems.find((n) => n.id === view);
  const currentTitle =
    view === 'detail' ? 'Invoice report' : activeNav?.label || 'Overview';
  const selectedInvoice = selectedInvoiceId
    ? invoices.find((i) => i.id === selectedInvoiceId) || null
    : null;

  const flaggedCount = invoices.filter((i) => i.audit?.status !== 'verified').length;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Mobile Sidebar Backdrop */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-30 bg-slate-950/50 lg:hidden"
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-60 bg-slate-900 text-slate-300 flex flex-col transition-transform duration-200 lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-800">
          <button
            type="button"
            onClick={() => {
              setShowLanding(true);
              window.location.hash = 'landing';
            }}
            className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap"
          >
            AuditGuard <span className="text-emerald-400">AI</span>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden p-1 text-slate-400 hover:text-white"
            aria-label="Close navigation"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-5 space-y-6">
          <div>
            <p className="px-3 mb-2 text-xs font-semibold text-slate-500">Workspace</p>
            <div className="space-y-1">
              {visibleNavItems.filter((i) => i.group === 'workspace').map(
                ({ id, label, Icon }) => {
                  const active = view === id || (view === 'detail' && id === 'invoices');
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => navigate(id)}
                      className={`w-full flex items-center gap-3 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-emerald-400' : 'text-slate-400'
                        }`}
                        aria-hidden="true"
                      />
                      <span>{label}</span>
                    </button>
                  );
                }
              )}
            </div>
          </div>

          <div>
            <p className="px-3 mb-2 text-xs font-semibold text-slate-500">Intelligence</p>
            <div className="space-y-1">
              {visibleNavItems.filter((i) => i.group === 'intelligence').map(
                ({ id, label, Icon }) => {
                  const active = view === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => navigate(id)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-300 hover:bg-slate-800/60 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-emerald-400' : 'text-slate-400'
                          }`}
                          aria-hidden="true"
                        />
                        <span>{label}</span>
                      </span>
                      {id === 'audit' && flaggedCount > 0 && (
                        <span className="font-mono text-[11px] text-amber-400 tabular-nums">
                          {flaggedCount}
                        </span>
                      )}
                    </button>
                  );
                }
              )}
            </div>
          </div>
        </nav>

        <div className="p-4 border-t border-slate-800 text-xs text-slate-400 space-y-2">
          <div>
            <p className="font-medium text-slate-200 truncate">
              {authStatus?.authenticated
                ? `Live Workspace · ${authStatus.username}`
                : 'Preview Mode (Mock Data)'}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 truncate">
              {invoices.length} invoices ·{' '}
              {authStatus?.authenticated ? 'Your live records' : 'Read-only preview'}
            </p>
          </div>
          {!authStatus?.authenticated ? (
            <button
              type="button"
              onClick={() => setAuthModalOpen(true)}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-md transition-colors"
            >
              <LogIn className="w-3 h-3" aria-hidden="true" />
              <span>Sign in to upload &amp; edit</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={handleSignOut}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[11px] font-medium text-slate-300 bg-slate-800 hover:bg-slate-700 rounded-md transition-colors"
            >
              <LogOut className="w-3 h-3" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 px-5 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-950 border border-slate-200 rounded-lg"
              aria-label="Open navigation"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 truncate">
              <span>Workspace</span>
              <span aria-hidden="true">/</span>
              <strong className="font-semibold text-slate-900 truncate">
                {currentTitle}
              </strong>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {authStatus?.authenticated ? (
              <button
                type="button"
                onClick={handleSignOut}
                title="Sign out"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                <span className="hidden sm:inline">{authStatus.username}</span>
                <span className="text-slate-400 hidden sm:inline">·</span>
                <span>Sign out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                <span>Sign in</span>
              </button>
            )}

            {view !== 'chat' && (
              <button
                type="button"
                onClick={() => setChatDrawerOpen(true)}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>Ask AI</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-5 sm:p-8 max-w-7xl w-full mx-auto">
          {loading ? (
            <div className="space-y-4">
              <div className="h-8 w-56 bg-slate-200 rounded animate-pulse" />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-28 bg-white border border-slate-200 rounded-xl"
                  />
                ))}
              </div>
              <div className="h-64 bg-white border border-slate-200 rounded-xl" />
            </div>
          ) : (
            <>
              {view === 'dashboard' && (
                <DashboardView
                  invoices={invoices}
                  authenticated={Boolean(authStatus?.authenticated)}
                  n8nEnabled={n8nEnabled}
                  onNavigate={navigate}
                  onOpenInvoice={openInvoice}
                  onLoadSample={() => void handleLoadSample()}
                />
              )}
              {view === 'invoices' && (
                <InvoicesView
                  invoices={invoices}
                  authenticated={Boolean(authStatus?.authenticated)}
                  onRequireAuth={() => setAuthModalOpen(true)}
                  onNavigate={navigate}
                  onOpenInvoice={openInvoice}
                  onCreated={(created) => setInvoices((prev) => [created, ...prev])}
                  onUpdated={(updated) =>
                    setInvoices((prev) =>
                      prev.map((inv) => (inv.id === updated.id ? updated : inv))
                    )
                  }
                  onDeleted={(id) =>
                    setInvoices((prev) => prev.filter((inv) => inv.id !== id))
                  }
                  onLoadSample={handleLoadSample}
                  onClearWorkspace={handleClearWorkspace}
                  onToast={showToast}
                />
              )}
              {view === 'detail' && selectedInvoice && (
                <InvoiceDetailView
                  invoice={selectedInvoice}
                  authenticated={Boolean(authStatus?.authenticated)}
                  onRequireAuth={() => setAuthModalOpen(true)}
                  onBack={() => navigate('invoices')}
                  onUpdated={(updated) =>
                    setInvoices((prev) =>
                      prev.map((inv) => (inv.id === updated.id ? updated : inv))
                    )
                  }
                  onDeleted={(id) => {
                    setInvoices((prev) => prev.filter((inv) => inv.id !== id));
                    navigate('invoices');
                  }}
                  onToast={showToast}
                />
              )}
              {view === 'detail' && !selectedInvoice && (
                <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
                  <p className="text-sm font-semibold text-slate-900">
                    Invoice record not found
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('invoices')}
                    className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-lg"
                  >
                    Return to Inbox
                  </button>
                </div>
              )}
              {view === 'upload' && (
                <UploadView
                  health={health}
                  authenticated={Boolean(authStatus?.authenticated)}
                  onRequireAuth={() => setAuthModalOpen(true)}
                  onInvoicesAdded={refreshData}
                  onOpenInvoice={openInvoice}
                  onToast={showToast}
                />
              )}
              {view === 'email' && (
                <EmailView
                  health={health}
                  onSynced={refreshData}
                  onToast={showToast}
                />
              )}
              {view === 'chat' && (
                <div className="space-y-5">
                  <div>
                    <h1 className="font-display text-2xl font-bold tracking-tight text-slate-950">
                      AI financial assistant
                    </h1>
                    <p className="text-sm text-slate-500 mt-1">
                      Ask natural-language questions grounded in your active invoice inbox.
                    </p>
                  </div>
                  <ChatPanel
                    messages={chatMessages}
                    setMessages={setChatMessages}
                    health={health}
                    invoices={invoices}
                    authenticated={Boolean(authStatus?.authenticated)}
                    onRequireAuth={() => setAuthModalOpen(true)}
                    onOpenInvoice={openInvoice}
                  />
                </div>
              )}
              {view === 'suppliers' && (
                <SuppliersView
                  invoices={invoices}
                  authenticated={Boolean(authStatus?.authenticated)}
                  onRequireAuth={() => setAuthModalOpen(true)}
                  onNavigate={navigate}
                  onOpenInvoice={openInvoice}
                  onLoadSample={handleLoadSample}
                  onToast={showToast}
                />
              )}
              {view === 'audit' && (
                <AuditView
                  invoices={invoices}
                  authenticated={Boolean(authStatus?.authenticated)}
                  onRequireAuth={() => setAuthModalOpen(true)}
                  onOpenInvoice={openInvoice}
                  onUpdated={(updated) =>
                    setInvoices((prev) =>
                      prev.map((inv) => (inv.id === updated.id ? updated : inv))
                    )
                  }
                  onToast={showToast}
                />
              )}
              {view === 'reports' && (
                <ReportsView invoices={invoices} onToast={showToast} />
              )}
              {view === 'settings' && (
                <SettingsView health={health} onToast={showToast} />
              )}
            </>
          )}
        </main>
      </div>

      {/* Quick-Access AI Chat Slide-Over Drawer */}
      {chatDrawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div
            onClick={() => setChatDrawerOpen(false)}
            className="fixed inset-0 bg-slate-950/40"
          />
          <div className="relative z-10 w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col shadow-xl">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-bold text-slate-950">
                  AI Invoice Assistant
                </h2>
                <p className="text-xs text-slate-500">
                  Query {invoices.length} workspace invoices
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChatDrawerOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100"
                aria-label="Close AI assistant"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <ChatPanel
                messages={chatMessages}
                setMessages={setChatMessages}
                health={health}
                invoices={invoices}
                authenticated={Boolean(authStatus?.authenticated)}
                onRequireAuth={() => setAuthModalOpen(true)}
                onOpenInvoice={openInvoice}
                compact
              />
            </div>
          </div>
        </div>
      )}

      <AuthModal
        open={authModalOpen}
        authStatus={authStatus}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(next) => {
          setAuthStatus(next);
          void refreshData();
        }}
        onToast={showToast}
      />

      {/* Toast */}
      {toastMsg && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white text-xs font-medium px-4 py-3 rounded-lg shadow-lg max-w-sm"
        >
          {toastMsg}
        </div>
      )}
    </div>
  );
}
