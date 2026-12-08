import { useState, useRef, useEffect, type FormEvent } from 'react';
import { Send, RotateCcw, FileText, Sparkles, Workflow } from 'lucide-react';
import { api } from '../api';
import type { ChatMessage, HealthStatus } from '../types';

interface ChatPanelProps {
  messages: ChatMessage[];
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  health: HealthStatus | null;
  onOpenInvoice: (id: string) => void;
  compact?: boolean;
}

const STARTER_QUESTIONS = [
  'How much did my business spend in total?',
  'Which invoices have audit warnings or calculation errors?',
  'Show all duplicate invoice numbers.',
  'Which supplier has the highest total expenditure?',
  'How much CGST and SGST is recorded across all invoices?',
  'List all pending or unpaid invoices.',
];

export function ChatPanel({
  messages,
  setMessages,
  health,
  onOpenInvoice,
  compact = false,
}: ChatPanelProps) {
  const [input, setInput] = useState('');
  const [engine, setEngine] = useState<'auto' | 'gemini' | 'n8n'>('auto');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  async function sendQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    setError(null);
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
    };

    const historyPayload = messages.map((m) => ({
      role: m.role,
      content: m.content,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const reply = await api.chat({
        message: trimmed,
        history: historyPayload,
        engine,
      });

      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: reply.answer,
        engine: reply.engine,
        sources: reply.sources,
        suggested_questions: reply.suggested_questions,
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'AI chat failed';
      setError(msg);
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content: `Could not complete request: ${msg}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    void sendQuestion(input);
  }

  function handleReset() {
    setError(null);
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        content:
          'Ask anything about your workspace invoices—total spend, GST breakdown, duplicate invoice numbers, supplier comparisons, or flagged discrepancies.',
        suggested_questions: STARTER_QUESTIONS.slice(0, 3),
      },
    ]);
  }

  const latestSuggestions =
    [...messages]
      .reverse()
      .find((m) => m.role === 'assistant' && m.suggested_questions?.length)
      ?.suggested_questions || STARTER_QUESTIONS.slice(0, 4);

  return (
    <div
      className={
        compact
          ? 'flex flex-col h-full bg-white'
          : 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'
      }
    >
      <div
        className={
          compact
            ? 'flex flex-col flex-1 min-h-0'
            : 'lg:col-span-8 flex flex-col bg-white border border-slate-200 rounded-xl overflow-hidden h-[640px]'
        }
      >
        {/* Chat toolbar */}
        <div className="px-4 py-3 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <Sparkles className="w-4 h-4 text-emerald-600" aria-hidden="true" />
            <span className="font-medium text-slate-900">
              {health?.n8n_chat_configured && engine !== 'gemini'
                ? 'n8n Workflow + Gemini AI'
                : 'Gemini AI'}
            </span>
            <span aria-hidden="true">·</span>
            <span>Grounded on active workspace</span>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex items-center p-0.5 bg-slate-200/70 rounded-lg text-xs">
              {(['auto', 'gemini', 'n8n'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setEngine(mode)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors whitespace-nowrap ${
                    engine === mode
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mode === 'auto' ? 'Auto' : mode === 'gemini' ? 'Gemini AI' : 'n8n'}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleReset}
              title="New conversation"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Clear</span>
            </button>
          </div>
        </div>

        {/* Messages */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${
                msg.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              <div
                className={`max-w-[88%] rounded-xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  msg.role === 'user'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-800 border border-slate-200/70'
                }`}
              >
                {msg.content}

                {msg.sources && msg.sources.length > 0 && (
                  <div className="mt-3 pt-2.5 border-t border-slate-200 flex flex-wrap gap-2">
                    {msg.sources.map((src, i) => (
                      <button
                        key={`${src.invoice_id}-${i}`}
                        type="button"
                        onClick={() => onOpenInvoice(src.invoice_id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-emerald-800 bg-white hover:bg-emerald-50 border border-emerald-200 rounded-md transition-colors"
                      >
                        <FileText className="w-3 h-3" aria-hidden="true" />
                        <span>{src.invoice_number}</span>
                        <span className="text-slate-400">·</span>
                        <span className="text-slate-600">{src.supplier_name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {msg.role === 'assistant' && msg.engine && (
                <span className="mt-1 text-[11px] text-slate-400 flex items-center gap-1">
                  {msg.engine === 'n8n' ? (
                    <Workflow className="w-3 h-3" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-3 h-3" aria-hidden="true" />
                  )}
                  <span>Answered via {msg.engine === 'n8n' ? 'n8n webhook' : 'Gemini AI'}</span>
                </span>
              )}
            </div>
          ))}

          {loading && (
            <div className="flex items-start">
              <div className="bg-slate-100 border border-slate-200/70 rounded-xl px-4 py-3 text-sm text-slate-500">
                Analysing workspace records…
              </div>
            </div>
          )}

          {error && (
            <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {error}
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* Suggested prompts strip when compact */}
        {compact && latestSuggestions.length > 0 && (
          <div className="px-4 py-2 border-t border-slate-100 flex gap-2 overflow-x-auto">
            {latestSuggestions.slice(0, 3).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void sendQuestion(q)}
                disabled={loading}
                className="text-xs text-slate-700 bg-slate-100 hover:bg-slate-200/80 px-2.5 py-1.5 rounded-md whitespace-nowrap transition-colors shrink-0"
              >
                {q}
              </button>
            ))}
          </div>
        )}

        {/* Input */}
        <form
          onSubmit={handleSubmit}
          className="p-3 border-t border-slate-200 bg-white flex items-center gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a question about invoices, GST, or suppliers..."
            aria-label="Ask a question about invoices"
            className="flex-1 px-3.5 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600 focus:bg-white transition-colors"
            disabled={loading}
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <span>Send</span>
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </form>
      </div>

      {/* Side Suggested Questions (Full Page View Only) */}
      {!compact && (
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-xl p-5">
          <h2 className="font-display text-base font-bold text-slate-900">
            Suggested prompts
          </h2>
          <p className="text-xs text-slate-500 mt-1 mb-4">
            Click any prompt to query your current invoice records directly.
          </p>
          <div className="space-y-2">
            {STARTER_QUESTIONS.map((q) => (
              <button
                key={q}
                type="button"
                disabled={loading}
                onClick={() => void sendQuestion(q)}
                className="w-full text-left px-3.5 py-2.5 text-xs font-medium text-slate-700 bg-slate-50 hover:bg-emerald-50 hover:text-emerald-900 border border-slate-200 hover:border-emerald-200 rounded-lg transition-colors"
              >
                {q}
              </button>
            ))}
          </div>
        </aside>
      )}
    </div>
  );
}
