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
  invoiceWebhookUrl: string;
  allowHttp: boolean;
}

function validateEndpoint(rawUrl: string, allowHttp: boolean): string {
  if (!rawUrl) {
    throw new Error('webhook is not configured');
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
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
  return parsed.toString();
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
  const url = validateEndpoint(config.invoiceWebhookUrl, config.allowHttp);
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
  };
  if (config.secret) {
    headers['X-Webhook-Secret'] = config.secret;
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
    throw new Error('webhook is unavailable');
  }

  if (res.status < 200 || res.status >= 300) {
    throw new Error('webhook is unavailable');
  }

  const text = await res.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_RESPONSE_BYTES) {
    throw new Error('invalid webhook response');
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new Error('invalid webhook response');
  }
}
