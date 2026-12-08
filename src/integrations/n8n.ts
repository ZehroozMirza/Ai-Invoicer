import crypto from 'node:crypto';
import path from 'node:path';
import type { SupportedDocumentMime } from '../validation/document.js';

const MAX_RESPONSE_BYTES = 4 * 1024 * 1024;

const MIME_EXTENSIONS: Record<SupportedDocumentMime, string> = {
  'image/webp': '.webp',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'application/pdf': '.pdf',
};

export interface N8nClientConfig {
  timeoutMs: number;
  secret: string;
  apiKey?: string;
  baseUrl?: string;
  invoiceWebhookUrl: string;
  allowHttp: boolean;
}

export interface N8nWorkflowStatus {
  key: string;
  label: string;
  envVar: string;
  configured: boolean;
  validUrl: boolean;
  host: string | null;
}

export interface N8nTestResult {
  key: string;
  label: string;
  status: 'connected' | 'reachable' | 'unreachable' | 'not_configured' | 'invalid_url';
  httpStatus?: number;
  latencyMs?: number;
  message: string;
}

const WORKFLOW_DEFS = [
  { key: 'health', label: 'Health Check', envVar: 'N8N_HEALTH_WEBHOOK' },
  { key: 'invoice', label: 'Invoice Analysis', envVar: 'N8N_INVOICE_ANALYSIS_WEBHOOK' },
  { key: 'bulk', label: 'Bulk Analysis', envVar: 'N8N_BULK_ANALYSIS_WEBHOOK' },
  { key: 'email', label: 'Email Sync (Gmail)', envVar: 'N8N_EMAIL_FETCH_WEBHOOK' },
  { key: 'chat', label: 'Workflow AI Chat', envVar: 'N8N_CHAT_WEBHOOK' },
  { key: 'report', label: 'Report Generator', envVar: 'N8N_REPORT_WEBHOOK' },
  { key: 'supplier', label: 'Supplier Analysis', envVar: 'N8N_SUPPLIER_ANALYSIS_WEBHOOK' },
] as const;

export function getN8nAuthHeaders(): Record<string, string> {
  const secret = (process.env.N8N_WEBHOOK_SECRET || '').trim();
  const apiKey = (process.env.N8N_API_KEY || '').trim();
  const headers: Record<string, string> = {};
  const effectiveSecret = secret || apiKey;
  if (effectiveSecret) {
    headers['X-Webhook-Secret'] = effectiveSecret;
  }
  if (apiKey) {
    headers['X-N8N-API-KEY'] = apiKey;
  }
  return headers;
}

export function validateWebhookUrl(
  rawUrl: string,
  allowHttp: boolean,
  baseUrl?: string
): URL {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('webhook is not configured');
  }

  let parsed: URL;
  try {
    if (trimmed.startsWith('/') && baseUrl && baseUrl.trim()) {
      parsed = new URL(trimmed, baseUrl.trim());
    } else {
      parsed = new URL(trimmed);
    }
  } catch {
    throw new Error('webhook is not configured');
  }

  if (
    !parsed.host ||
    parsed.username ||
    parsed.password ||
    parsed.hash ||
    (parsed.protocol !== 'https:' && !(allowHttp && parsed.protocol === 'http:'))
  ) {
    throw new Error('webhook is not configured');
  }
  return parsed;
}

function normalizeFilename(filename: string, mime: SupportedDocumentMime): string {
  const base = path.basename(filename.replaceAll('\\', '/')) || 'invoice';
  const ext = MIME_EXTENSIONS[mime];
  const currentExt = path.extname(base).toLowerCase();
  if (
    ext &&
    currentExt !== ext &&
    !(mime === 'image/jpeg' && currentExt === '.jpeg')
  ) {
    return `${base.slice(0, base.length - currentExt.length)}${ext}`;
  }
  return base;
}

function parseN8nJsonResponse(text: string): unknown {
  if (Buffer.byteLength(text, 'utf8') > MAX_RESPONSE_BYTES) {
    throw new Error('invalid webhook response');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('invalid webhook response');
  }
  // n8n "Respond to Webhook" nodes often wrap single objects in a 1-element array
  if (Array.isArray(parsed) && parsed.length === 1) {
    return parsed[0];
  }
  return parsed;
}

export async function postInvoiceToN8n(
  config: N8nClientConfig,
  filename: string,
  fileData: Buffer,
  mime: SupportedDocumentMime,
  fields: Record<string, string>
): Promise<unknown> {
  if (!fileData.length) {
    throw new Error('empty document');
  }
  const url = validateWebhookUrl(
    config.invoiceWebhookUrl,
    config.allowHttp,
    config.baseUrl ?? process.env.N8N_BASE_URL
  ).toString();
  const safeName = normalizeFilename(filename, mime);

  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(fileData)], { type: mime }), safeName);

  const allowedFields = [
    'request_id',
    'user_id',
    'business_id',
    'source',
    'purchase_order_id',
    'workflow_token',
    'ticket_id',
    'title',
    'description',
  ];
  for (const key of allowedFields) {
    const val = fields[key];
    if (val) {
      form.append(key, val);
    }
  }

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...getN8nAuthHeaders(),
  };
  if (config.secret) {
    headers['X-Webhook-Secret'] = config.secret;
  }
  if (config.apiKey) {
    headers['X-N8N-API-KEY'] = config.apiKey;
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: form,
      redirect: 'manual',
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  } catch {
    throw new Error('n8n webhook is unavailable');
  }

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`n8n webhook returned HTTP ${res.status}`);
  }

  const text = await res.text();
  return parseN8nJsonResponse(text);
}

export async function postJsonToN8n(
  webhookUrl: string,
  secret: string,
  payload: Record<string, unknown>,
  allowHttp: boolean,
  timeoutMs = 60_000
): Promise<unknown> {
  const url = validateWebhookUrl(
    webhookUrl,
    allowHttp,
    process.env.N8N_BASE_URL
  ).toString();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    ...getN8nAuthHeaders(),
  };
  if (secret) {
    headers['X-Webhook-Secret'] = secret;
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new Error('n8n webhook is unavailable');
  }

  if (res.status < 200 || res.status >= 300) {
    throw new Error(`n8n webhook returned HTTP ${res.status}`);
  }

  const text = await res.text();
  return parseN8nJsonResponse(text);
}

export function inspectN8nWorkflows(allowHttp: boolean): {
  baseUrlConfigured: boolean;
  secretConfigured: boolean;
  apiKeyConfigured: boolean;
  workflows: N8nWorkflowStatus[];
} {
  const baseUrl = (process.env.N8N_BASE_URL || '').trim();
  const workflows: N8nWorkflowStatus[] = WORKFLOW_DEFS.map((def) => {
    const raw = (process.env[def.envVar] || '').trim();
    if (!raw) {
      return {
        key: def.key,
        label: def.label,
        envVar: def.envVar,
        configured: false,
        validUrl: false,
        host: null,
      };
    }
    try {
      const parsed = validateWebhookUrl(raw, allowHttp, baseUrl);
      return {
        key: def.key,
        label: def.label,
        envVar: def.envVar,
        configured: true,
        validUrl: true,
        host: parsed.host,
      };
    } catch {
      return {
        key: def.key,
        label: def.label,
        envVar: def.envVar,
        configured: true,
        validUrl: false,
        host: null,
      };
    }
  });

  return {
    baseUrlConfigured: Boolean(baseUrl),
    secretConfigured: Boolean((process.env.N8N_WEBHOOK_SECRET || '').trim()),
    apiKeyConfigured: Boolean((process.env.N8N_API_KEY || '').trim()),
    workflows,
  };
}

export async function testN8nConnectivity(allowHttp: boolean): Promise<{
  results: N8nTestResult[];
  apiCheck?: {
    status: 'connected' | 'unreachable' | 'not_configured';
    message: string;
    workflowCount?: number;
  };
  summary: {
    configured: number;
    connected: number;
  };
}> {
  const baseUrl = (process.env.N8N_BASE_URL || '').trim();
  const apiKey = (process.env.N8N_API_KEY || '').trim();
  const authHeaders = getN8nAuthHeaders();
  const results: N8nTestResult[] = [];

  let apiCheck:
    | {
        status: 'connected' | 'unreachable' | 'not_configured';
        message: string;
        workflowCount?: number;
      }
    | undefined;

  if (baseUrl && apiKey) {
    try {
      const apiUrl = validateWebhookUrl('/api/v1/workflows?limit=25', allowHttp, baseUrl);
      const res = await fetch(apiUrl.toString(), {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'X-N8N-API-KEY': apiKey,
        },
        redirect: 'manual',
        signal: AbortSignal.timeout(7000),
      });
      if (res.ok) {
        const json = (await res.json()) as { data?: unknown[] };
        const count = Array.isArray(json?.data) ? json.data.length : undefined;
        apiCheck = {
          status: 'connected',
          workflowCount: count,
          message:
            count != null
              ? `n8n REST API authenticated (${count} workflow(s) visible)`
              : `n8n REST API authenticated at ${apiUrl.host}`,
        };
      } else {
        apiCheck = {
          status: 'unreachable',
          message: `n8n REST API returned HTTP ${res.status}`,
        };
      }
    } catch {
      apiCheck = {
        status: 'unreachable',
        message: 'Could not reach n8n REST API at N8N_BASE_URL',
      };
    }
  } else {
    apiCheck = {
      status: 'not_configured',
      message: 'Set N8N_BASE_URL and N8N_API_KEY to verify n8n instance API directly',
    };
  }

  for (const def of WORKFLOW_DEFS) {
    const raw = (process.env[def.envVar] || '').trim();
    if (!raw) {
      results.push({
        key: def.key,
        label: def.label,
        status: 'not_configured',
        message: `${def.envVar} is not set`,
      });
      continue;
    }

    let parsed: URL;
    try {
      parsed = validateWebhookUrl(raw, allowHttp, baseUrl);
    } catch {
      results.push({
        key: def.key,
        label: def.label,
        status: 'invalid_url',
        message: 'Invalid URL scheme or host',
      });
      continue;
    }

    const start = Date.now();
    try {
      if (def.key === 'health') {
        const requestId = crypto.randomBytes(12).toString('hex');
        const res = await fetch(parsed.toString(), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            ...authHeaders,
          },
          body: JSON.stringify({ request_id: requestId }),
          redirect: 'manual',
          signal: AbortSignal.timeout(8000),
        });
        const latencyMs = Date.now() - start;
        results.push({
          key: def.key,
          label: def.label,
          status: res.ok ? 'connected' : 'unreachable',
          httpStatus: res.status,
          latencyMs,
          message: res.ok
            ? `Health webhook responded (${res.status}) in ${latencyMs}ms`
            : `Health webhook returned HTTP ${res.status}`,
        });
      } else {
        let res = await fetch(parsed.toString(), {
          method: 'OPTIONS',
          headers: authHeaders,
          redirect: 'manual',
          signal: AbortSignal.timeout(6000),
        });
        if (res.status >= 500) {
          res = await fetch(parsed.toString(), {
            method: 'HEAD',
            headers: authHeaders,
            redirect: 'manual',
            signal: AbortSignal.timeout(6000),
          });
        }
        const latencyMs = Date.now() - start;
        const reachable = res.status < 500;
        results.push({
          key: def.key,
          label: def.label,
          status: reachable ? 'reachable' : 'unreachable',
          httpStatus: res.status,
          latencyMs,
          message: reachable
            ? `Endpoint reachable at ${parsed.host} (HTTP ${res.status}, ${latencyMs}ms)`
            : `Endpoint returned server error HTTP ${res.status}`,
        });
      }
    } catch {
      results.push({
        key: def.key,
        label: def.label,
        status: 'unreachable',
        latencyMs: Date.now() - start,
        message: `Could not reach ${parsed.host}`,
      });
    }
  }

  const configured = results.filter((r) => r.status !== 'not_configured').length;
  const connected = results.filter(
    (r) => r.status === 'connected' || r.status === 'reachable'
  ).length;

  return { results, apiCheck, summary: { configured, connected } };
}
