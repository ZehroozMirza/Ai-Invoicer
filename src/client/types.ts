export interface InvoiceItem {
  name: string;
  quantity: number | null;
  unit: string | null;
  unit_price: number | null;
  unit_price_incl_tax?: number | null;
  taxable_value?: number | null;
  tax_rate?: number | null;
  total?: number | null;
}

export interface InvoiceRecord {
  id: string;
  invoice_number: string;
  invoice_date: string;
  due_date?: string;
  currency: string;
  invoice_type: string | null;
  source: string;
  supplier: {
    name: string;
    gstin: string | null;
  };
  buyer: {
    name: string | null;
  };
  items: InvoiceItem[];
  financials: {
    subtotal?: number | null;
    discount?: number | null;
    taxable_amount: number | null;
    tax_amount?: number | null;
    cgst?: number | null;
    sgst?: number | null;
    igst?: number | null;
    grand_total: number;
  };
  payment: {
    status: string;
  };
  audit: {
    status: string;
    findings: string[];
    potential_loss: number | null;
  };
  missing_fields: string[];
  synthetic?: boolean;
}

export interface HealthStatus {
  backend: string;
  database: string;
  n8n: string;
  n8n_enabled: boolean;
  ai: string;
  gemini_configured: boolean;
  mode: string;
  n8n_invoice_configured: boolean;
  n8n_chat_configured: boolean;
  n8n_email_configured: boolean;
  max_upload_mb: number;
}

export interface AuthStatus {
  authenticated: boolean;
  username: string | null;
  setupRequired: boolean;
  configured?: boolean;
  configuredUsername: string;
}

export interface N8nWorkflowStatus {
  key: string;
  label: string;
  envVar: string;
  configured: boolean;
  validUrl: boolean;
  host: string | null;
}

export interface N8nStatusResponse {
  baseUrlConfigured: boolean;
  secretConfigured: boolean;
  apiKeyConfigured: boolean;
  workflows: N8nWorkflowStatus[];
}

export interface N8nTestResult {
  key: string;
  label: string;
  status: 'connected' | 'reachable' | 'unreachable' | 'not_configured' | 'invalid_url';
  httpStatus?: number;
  latencyMs?: number;
  message: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  engine?: string;
  attachmentPreviewUrl?: string;
  attachmentName?: string;
  sources?: Array<{
    invoice_id: string;
    invoice_number: string;
    supplier_name: string;
  }>;
  suggested_questions?: string[];
}

export type WorkspaceView =
  | 'dashboard'
  | 'invoices'
  | 'upload'
  | 'email'
  | 'chat'
  | 'suppliers'
  | 'audit'
  | 'reports'
  | 'settings'
  | 'detail';
