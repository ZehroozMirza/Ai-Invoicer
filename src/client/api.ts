import type {
  AuthStatus,
  HealthStatus,
  InvoiceRecord,
  N8nStatusResponse,
  N8nTestResult,
} from './types';

let memoryAuthToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }
  const res = await fetch(url, { ...init, headers });
  let data: unknown;
  try {
    data = await res.json();
  } catch {
    throw new Error('Invalid server response');
  }
  if (!res.ok) {
    const errObj = data as { error?: string };
    throw new Error(errObj?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export function formatMoney(value: number | null | undefined, currency = 'INR'): string {
  const num = Number(value ?? 0);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: /^[A-Z]{3}$/.test(currency) ? currency : 'INR',
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `${currency} ${num.toLocaleString(locale, { maximumFractionDigits: 2 })}`;
  }
}

export const api = {
  getAuthStatus: () => requestJson<AuthStatus>('/api/auth/status'),
  login: (payload: { username: string; password: string }) =>
    requestJson<{
      authenticated: boolean;
      username: string;
      token: string;
      setupRequired: boolean;
      configured?: boolean;
    }>('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  getHealth: () => requestJson<HealthStatus>('/api/health'),
  getN8nStatus: () => requestJson<N8nStatusResponse>('/api/n8n/status'),
  testN8n: () =>
    requestJson<{
      results: N8nTestResult[];
      apiCheck?: {
        status: 'connected' | 'unreachable' | 'not_configured';
        message: string;
        workflowCount?: number;
      };
      summary: { configured: number; connected: number };
    }>('/api/n8n/test', { method: 'POST' }),

  getInvoices: () =>
    requestJson<{ invoices: InvoiceRecord[]; is_live?: boolean }>('/api/invoices'),
  syncWorkspace: (invoices: InvoiceRecord[]) =>
    requestJson<{ invoices: InvoiceRecord[]; count: number }>(
      '/api/workspace/sync',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ invoices }),
      }
    ),
  loadSampleWorkspace: () =>
    requestJson<{ invoices: InvoiceRecord[]; count: number }>(
      '/api/workspace/load-sample',
      { method: 'POST' }
    ),
  clearWorkspace: () =>
    requestJson<{ invoices: InvoiceRecord[]; count: number }>(
      '/api/workspace/clear',
      { method: 'POST' }
    ),
  getInvoice: (id: string) =>
    requestJson<InvoiceRecord>(`/api/invoices/${encodeURIComponent(id)}`),
  createInvoice: (payload: {
    invoice_number?: string;
    invoice_date: string;
    due_date?: string;
    currency: string;
    supplier_name: string;
    supplier_gstin?: string;
    buyer_name?: string;
    subtotal?: number | null;
    tax_amount?: number | null;
    grand_total: number;
    payment_status?: string;
    items?: Array<{
      name: string;
      quantity?: number | null;
      unit?: string | null;
      unit_price?: number | null;
      total?: number | null;
    }>;
  }) =>
    requestJson<InvoiceRecord>('/api/invoices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateInvoice: (
    id: string,
    patch: {
      payment_status?: string;
      audit_status?: string;
      finding_note?: string;
      invoice_number?: string;
      invoice_date?: string;
      due_date?: string;
      currency?: string;
      supplier_name?: string;
      supplier_gstin?: string | null;
      subtotal?: number | null;
      tax_amount?: number | null;
      grand_total?: number;
      items?: Array<{
        name: string;
        quantity?: number | null;
        unit?: string | null;
        unit_price?: number | null;
        total?: number | null;
      }>;
    }
  ) =>
    requestJson<InvoiceRecord>(`/api/invoices/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  deleteInvoice: (id: string) =>
    requestJson<{ success: boolean }>(`/api/invoices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  uploadInvoices: (files: File[], engine: 'auto' | 'n8n' | 'gemini') => {
    const form = new FormData();
    form.append('engine', engine);
    for (const f of files) {
      form.append('files', f);
    }
    return requestJson<{
      demo: boolean;
      results: Array<{
        name: string;
        status: string;
        engine?: string;
        invoice_id?: string;
        message?: string;
        error?: string;
        invoice?: InvoiceRecord;
      }>;
    }>('/api/invoices/bulk-upload', {
      method: 'POST',
      body: form,
    });
  },

  chat: (payload: {
    message: string;
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    engine: 'auto' | 'gemini' | 'n8n';
    invoices?: InvoiceRecord[];
    attachment?: {
      base64: string;
      filename?: string;
    };
  }) =>
    requestJson<{
      success: boolean;
      engine: string;
      answer: string;
      sources?: Array<{
        invoice_id: string;
        invoice_number: string;
        supplier_name: string;
      }>;
      suggested_questions?: string[];
    }>('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  syncEmail: (payload: {
    date_from?: string;
    date_to?: string;
    max_emails?: number;
    unread_only?: boolean;
  }) =>
    requestJson<{
      success: boolean;
      imported: number;
      entry: {
        id: string;
        timestamp: string;
        status: string;
        imported: number;
        message: string;
      };
    }>('/api/invoices/sync-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  getEmailHistory: () =>
    requestJson<{
      history: Array<{
        id: string;
        timestamp: string;
        status: 'success' | 'error';
        imported: number;
        message: string;
      }>;
    }>('/api/email-history'),

  analyseSuppliers: (product?: string, invoices?: InvoiceRecord[]) =>
    requestJson<{ success: boolean; engine: string; message: string }>(
      '/api/suppliers/analyse',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ product: product || '', invoices }),
      }
    ),

  generateReport: (payload: {
    type: string;
    date_from: string;
    date_to: string;
    use_n8n?: boolean;
    invoices?: InvoiceRecord[];
  }) =>
    requestJson<{
      success: boolean;
      engine: string;
      is_live?: boolean;
      title: string;
      markdown: string;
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
      columns?: string[];
      rows?: string[][];
    }>('/api/reports/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
};
