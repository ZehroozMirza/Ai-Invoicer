import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import {
  analyseSuppliersWithGemini,
  chatWithInvoices,
  extractInvoiceWithGemini,
  isGeminiConfigured,
  type ChatAttachment,
  type ChatTurn,
} from './src/ai/gemini.js';
import { generateDemoReport } from './src/demo/report.js';
import { seedDemoInvoices, type InvoiceRecord } from './src/demo/seed.js';
import {
  inspectN8nWorkflows,
  postInvoiceToN8n,
  postJsonToN8n,
  testN8nConnectivity,
} from './src/integrations/n8n.js';
import { normalizeEnvelope, validateEnvelope } from './src/invoices/normalize.js';
import { validateDocument } from './src/validation/document.js';

function env(key: string, fallback: string): string {
  const value = process.env[key];
  return value && value !== '' ? value : fallback;
}

function generateId(): string {
  return crypto.randomBytes(16).toString('hex');
}

const isVercel = Boolean(process.env.VERCEL);
const allowHttp = env('APP_ENV', 'development') === 'development';
const n8nEnabled = process.env.N8N_ENABLED?.toLowerCase() === 'true';
const demoMode = process.env.DEMO_MODE
  ? process.env.DEMO_MODE.toLowerCase() === 'true'
  : !process.env.MONGODB_URI;

const LIVE_DATA_DIR = isVercel
  ? path.join(os.tmpdir(), 'auditguard-data')
  : path.resolve(process.cwd(), '.data');
const LIVE_DATA_FILE = path.join(LIVE_DATA_DIR, 'live-invoices.json');

function loadLiveInvoices(): InvoiceRecord[] {
  try {
    if (!fs.existsSync(LIVE_DATA_FILE)) return [];
    const raw = fs.readFileSync(LIVE_DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as InvoiceRecord[]) : [];
  } catch {
    return [];
  }
}

function saveLiveInvoices(records: InvoiceRecord[]): void {
  try {
    fs.mkdirSync(LIVE_DATA_DIR, { recursive: true });
    fs.writeFileSync(LIVE_DATA_FILE, JSON.stringify(records, null, 2), 'utf8');
  } catch {
    // Non-fatal on ephemeral/read-only environments
  }
}

const demoInvoices: InvoiceRecord[] = seedDemoInvoices();
let liveInvoices: InvoiceRecord[] = loadLiveInvoices();
const fileHashMap = new Map<string, string>();
const emailSyncHistory: Array<{
  id: string;
  timestamp: string;
  status: 'success' | 'error';
  imported: number;
  message: string;
}> = [];

const maxUploadMbRaw = Number.parseInt(env('MAX_UPLOAD_MB', '20'), 10);
const maxUploadMb =
  Number.isFinite(maxUploadMbRaw) && maxUploadMbRaw >= 1 && maxUploadMbRaw <= 100
    ? maxUploadMbRaw
    : 20;

const uploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: maxUploadMb * 1024 * 1024,
    files: 25,
  },
}).fields([
  { name: 'file', maxCount: 25 },
  { name: 'files', maxCount: 25 },
]);

function toInvoiceRecord(
  id: string,
  analysis: ReturnType<typeof validateEnvelope>,
  source: string
): InvoiceRecord {
  const inv = analysis.invoice;
  const supplier = (inv.supplier || {}) as Record<string, unknown>;
  const buyer = (inv.buyer || {}) as Record<string, unknown>;
  const financials = (inv.financials || {}) as Record<string, unknown>;
  const payment = (inv.payment || {}) as Record<string, unknown>;
  const audit = (analysis.audit || {}) as Record<string, unknown>;

  return {
    id,
    invoice_number: String(inv.invoice_number),
    invoice_date: String(inv.invoice_date),
    due_date: typeof inv.due_date === 'string' ? inv.due_date : undefined,
    currency: String(inv.currency || 'INR'),
    invoice_type: typeof inv.invoice_type === 'string' ? inv.invoice_type : 'purchase',
    source,
    supplier: {
      name: String(supplier.name || 'Unknown Supplier'),
      gstin: typeof supplier.gstin === 'string' ? supplier.gstin : null,
    },
    buyer: {
      name: typeof buyer.name === 'string' ? buyer.name : null,
    },
    items: Array.isArray(inv.items)
      ? inv.items.map((item) => {
          const it = (item || {}) as Record<string, unknown>;
          return {
            name: String(it.name || 'Line item'),
            quantity: typeof it.quantity === 'number' ? it.quantity : null,
            unit: typeof it.unit === 'string' ? it.unit : null,
            unit_price: typeof it.unit_price === 'number' ? it.unit_price : null,
            unit_price_incl_tax:
              typeof it.unit_price_incl_tax === 'number' ? it.unit_price_incl_tax : null,
            taxable_value: typeof it.taxable_value === 'number' ? it.taxable_value : null,
            tax_rate: typeof it.tax_rate === 'number' ? it.tax_rate : null,
            total: typeof it.total === 'number' ? it.total : null,
          };
        })
      : [],
    financials: {
      subtotal: typeof financials.subtotal === 'number' ? financials.subtotal : null,
      discount: typeof financials.discount === 'number' ? financials.discount : null,
      taxable_amount:
        typeof financials.taxable_amount === 'number' ? financials.taxable_amount : null,
      tax_amount: typeof financials.tax_amount === 'number' ? financials.tax_amount : null,
      cgst: typeof financials.cgst === 'number' ? financials.cgst : null,
      sgst: typeof financials.sgst === 'number' ? financials.sgst : null,
      igst: typeof financials.igst === 'number' ? financials.igst : null,
      grand_total: Number(financials.grand_total || 0),
    },
    payment: {
      status: typeof payment.status === 'string' ? payment.status : 'unknown',
    },
    audit: {
      status: typeof audit.status === 'string' ? audit.status : 'review',
      findings: Array.isArray(audit.findings)
        ? audit.findings.map((f) => String(f)).filter(Boolean)
        : [],
      potential_loss:
        typeof audit.potential_loss === 'number' ? audit.potential_loss : 0,
    },
    missing_fields: Array.isArray(inv.missing_fields)
      ? inv.missing_fields.map((m) => String(m))
      : [],
    synthetic: false,
  };
}

function enrichAuditChecks(
  record: InvoiceRecord,
  pool: InvoiceRecord[] = liveInvoices
): InvoiceRecord {
  const findings = [...(record.audit?.findings || []).filter(Boolean)];
  let status = record.audit?.status || 'verified';
  let potentialLoss = Number(record.audit?.potential_loss || 0);

  // Check duplicate invoice_number for the same supplier
  const duplicate = pool.find(
    (inv) =>
      inv.id !== record.id &&
      inv.invoice_number.trim().toLowerCase() === record.invoice_number.trim().toLowerCase() &&
      inv.supplier?.name?.trim().toLowerCase() === record.supplier?.name?.trim().toLowerCase()
  );
  if (duplicate) {
    const dupMsg = `Duplicate invoice number (${record.invoice_number}) already exists for ${record.supplier?.name}.`;
    if (!findings.some((f) => f.includes('Duplicate invoice number'))) {
      findings.push(dupMsg);
    }
    if (status === 'verified' || status === 'review') {
      status = 'warning';
    }
    if (potentialLoss === 0) {
      potentialLoss = Number(record.financials?.grand_total || 0);
    }
  }

  // Check basic subtotal + tax vs grand_total arithmetic when both are present
  const sub = record.financials?.subtotal;
  const grand = record.financials?.grand_total;
  const gstSum =
    Number(record.financials?.cgst || 0) +
    Number(record.financials?.sgst || 0) +
    Number(record.financials?.igst || 0);
  const tax =
    record.financials?.tax_amount != null
      ? Number(record.financials.tax_amount)
      : gstSum;

  if (typeof sub === 'number' && Number.isFinite(sub) && Number.isFinite(grand)) {
    const discount = Number(record.financials?.discount || 0);
    const expected = sub - discount + tax;
    const diff = Math.abs(expected - grand);
    if (diff > 2 && expected > 0) {
      const mathMsg = `Recorded grand total (${grand.toFixed(2)}) differs from subtotal + tax - discount (${expected.toFixed(2)}) by ${diff.toFixed(2)}.`;
      if (!findings.some((f) => f.includes('Recorded grand total'))) {
        findings.push(mathMsg);
      }
      status = 'critical';
      potentialLoss = Math.max(potentialLoss, Number(diff.toFixed(2)));
    }
  }

  return {
    ...record,
    audit: {
      status,
      findings,
      potential_loss: potentialLoss,
    },
  };
}

const app = express();

app.use((req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  next();
});

app.use(express.json({ limit: '15mb' }));

function getConfiguredUsername(): string {
  return (
    (process.env.WORKSPACE_USER || process.env.WORKSPACE_USERNAME || '').trim() ||
    'owner'
  );
}

function getConfiguredPassword(): string {
  const candidates = [
    process.env.WORKSPACE_PASSWORD,
    process.env.WORKSPACE_USER_PASS,
    process.env.WORKSPACE_USER_Pass,
    process.env.WORKSPACE_PASS,
    process.env.WORKSPACE_USER_PASSWORD,
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim() !== '') {
      return val.trim();
    }
  }
  return '';
}

function isEnvPasswordConfigured(): boolean {
  return Boolean(getConfiguredPassword());
}

// Stable HMAC key across serverless instances when SESSION_SECRET or workspace/AI secrets are configured
function resolveSessionSecret(): string {
  const explicit = (process.env.SESSION_SECRET || '').trim();
  if (explicit) return explicit;
  const pwd = getConfiguredPassword();
  const gemini = (process.env.GEMINI_API_KEY || '').trim();
  if (pwd || gemini) {
    return crypto
      .createHmac('sha256', 'auditguard-session-derive-v1')
      .update(`${getConfiguredUsername()}:${pwd}:${gemini}`)
      .digest('hex');
  }
  return crypto.randomBytes(32).toString('hex');
}

const sessionSecret = resolveSessionSecret();

function safeEqualText(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function issueAuthToken(username: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: username,
      exp: Date.now() + 24 * 60 * 60 * 1000,
    }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', sessionSecret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAuthToken(token: string): { username: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', sessionSecret)
    .update(payload)
    .digest('base64url');
  if (!safeEqualText(sig, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sub?: string;
      exp?: number;
    };
    if (!parsed.sub || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return { username: parsed.sub };
  } catch {
    return null;
  }
}

function getAuthenticatedUser(req: Request): { username: string } | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token) return null;
  return verifyAuthToken(token);
}

function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: 'Sign in to use this feature.' });
    return;
  }
  next();
}

function getActiveInvoices(req: Request): { invoices: InvoiceRecord[]; isLive: boolean } {
  const user = getAuthenticatedUser(req);
  if (user) {
    return { invoices: liveInvoices, isLive: true };
  }
  return { invoices: demoInvoices, isLive: false };
}

function resolveLivePoolWithFallback(bodyInvoices: unknown): InvoiceRecord[] {
  if (liveInvoices.length > 0) return liveInvoices;
  if (Array.isArray(bodyInvoices) && bodyInvoices.length > 0) {
    const valid = bodyInvoices
      .filter(
        (item): item is InvoiceRecord =>
          Boolean(item && typeof item === 'object' && 'id' in item && 'invoice_number' in item)
      )
      .slice(0, 200);
    if (valid.length > 0) {
      liveInvoices = valid;
      saveLiveInvoices(liveInvoices);
    }
  }
  return liveInvoices;
}

app.get('/api/auth/status', (req: Request, res: Response) => {
  const user = getAuthenticatedUser(req);
  res.json({
    authenticated: Boolean(user),
    username: user?.username || null,
    setupRequired: false,
    configured: isEnvPasswordConfigured(),
    configuredUsername: getConfiguredUsername(),
  });
});

app.post('/api/auth/claim', (_req: Request, res: Response) => {
  res.status(403).json({
    error: 'Workspace passcode setup via the UI is disabled. Sign in with configured environment credentials.',
  });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  if (!isEnvPasswordConfigured()) {
    res.status(503).json({
      error: 'Workspace password is not configured in server environment variables.',
    });
    return;
  }
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!username || !password) {
    res.status(400).json({ error: 'Username and password are required.' });
    return;
  }

  const expectedUser = getConfiguredUsername();
  const expectedPass = getConfiguredPassword();
  if (!safeEqualText(username, expectedUser) || !safeEqualText(password, expectedPass)) {
    res.status(401).json({ error: 'Invalid workspace credentials.' });
    return;
  }
  const token = issueAuthToken(expectedUser);
  res.json({
    authenticated: true,
    username: expectedUser,
    token,
    setupRequired: false,
    configured: true,
  });
});

app.get('/api/health', (_req: Request, res: Response) => {
  const n8nInfo = inspectN8nWorkflows(allowHttp);
  const configuredCount = n8nInfo.workflows.filter((w) => w.configured && w.validUrl).length;
  const geminiReady = isGeminiConfigured();

  res.json({
    backend: 'ok',
    database: isVercel ? 'stateless /tmp + browser sync' : 'local json workspace',
    n8n: n8nEnabled
      ? configuredCount > 0
        ? `${configuredCount} workflow(s) configured`
        : 'not configured'
      : 'disabled',
    n8n_enabled: n8nEnabled,
    ai: geminiReady ? 'gemini-4-hydrogen ready' : 'missing GEMINI_API_KEY',
    gemini_configured: geminiReady,
    mode: demoMode ? 'demo' : 'live',
    n8n_invoice_configured: n8nEnabled && Boolean((process.env.N8N_INVOICE_ANALYSIS_WEBHOOK || '').trim()),
    n8n_chat_configured: n8nEnabled && Boolean((process.env.N8N_CHAT_WEBHOOK || '').trim()),
    n8n_email_configured: n8nEnabled && Boolean((process.env.N8N_EMAIL_FETCH_WEBHOOK || '').trim()),
    max_upload_mb: maxUploadMb,
    env_configured: {
      gemini_api_key: geminiReady,
      mongodb_uri: Boolean((process.env.MONGODB_URI || '').trim()),
      mongodb_database: Boolean((process.env.MONGODB_DATABASE || '').trim()),
      demo_mode_set: Boolean((process.env.DEMO_MODE || '').trim()),
      n8n_enabled: n8nEnabled,
      n8n_base_url: Boolean((process.env.N8N_BASE_URL || '').trim()),
      n8n_api_key: Boolean((process.env.N8N_API_KEY || '').trim()),
      n8n_webhook_secret: Boolean((process.env.N8N_WEBHOOK_SECRET || '').trim()),
      n8n_health_webhook: Boolean((process.env.N8N_HEALTH_WEBHOOK || '').trim()),
      n8n_invoice_webhook: Boolean((process.env.N8N_INVOICE_ANALYSIS_WEBHOOK || '').trim()),
      n8n_bulk_webhook: Boolean((process.env.N8N_BULK_ANALYSIS_WEBHOOK || '').trim()),
      n8n_email_webhook: Boolean((process.env.N8N_EMAIL_FETCH_WEBHOOK || '').trim()),
      n8n_chat_webhook: Boolean((process.env.N8N_CHAT_WEBHOOK || '').trim()),
      n8n_report_webhook: Boolean((process.env.N8N_REPORT_WEBHOOK || '').trim()),
      n8n_supplier_webhook: Boolean((process.env.N8N_SUPPLIER_ANALYSIS_WEBHOOK || '').trim()),
      workspace_user: Boolean((process.env.WORKSPACE_USER || process.env.WORKSPACE_USERNAME || '').trim()),
      workspace_password: isEnvPasswordConfigured(),
      workspace_id: Boolean((process.env.WORKSPACE_ID || '').trim()),
      session_secret: Boolean((process.env.SESSION_SECRET || '').trim()),
    },
  });
});

app.get('/api/n8n/status', (_req: Request, res: Response) => {
  if (!n8nEnabled) {
    res.json({
      baseUrlConfigured: false,
      secretConfigured: false,
      apiKeyConfigured: false,
      workflows: [],
      disabled: true,
    });
    return;
  }
  res.json(inspectN8nWorkflows(allowHttp));
});

app.post('/api/n8n/test', async (_req: Request, res: Response) => {
  if (!n8nEnabled) {
    res.status(400).json({ error: 'n8n integration is currently disabled.' });
    return;
  }
  const result = await testN8nConnectivity(allowHttp);
  res.json(result);
});

app.post('/api/workspace/sync', requireAuth, (req: Request, res: Response) => {
  const pool = resolveLivePoolWithFallback(req.body?.invoices);
  res.json({ invoices: pool, count: pool.length });
});

app.post('/api/workspace/load-sample', requireAuth, (_req: Request, res: Response) => {
  const samples = seedDemoInvoices().map((inv) => ({
    ...inv,
    synthetic: true,
  }));
  const existingIds = new Set(liveInvoices.map((i) => i.id));
  for (const s of samples) {
    if (!existingIds.has(s.id)) {
      liveInvoices.push(s);
    }
  }
  saveLiveInvoices(liveInvoices);
  res.json({ invoices: liveInvoices, count: liveInvoices.length });
});

app.post('/api/workspace/clear', requireAuth, (_req: Request, res: Response) => {
  liveInvoices = [];
  fileHashMap.clear();
  saveLiveInvoices(liveInvoices);
  res.json({ invoices: [], count: 0 });
});

app.get('/api/invoices', (req: Request, res: Response) => {
  const { invoices: activeInvoices, isLive } = getActiveInvoices(req);
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  const source = typeof req.query.source === 'string' ? req.query.source.trim() : '';
  const auditStatus = typeof req.query.audit === 'string' ? req.query.audit.trim() : '';

  const filtered = activeInvoices.filter((inv) => {
    if (search) {
      const hay = `${inv.invoice_number} ${inv.supplier?.name || ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    if (source && inv.source !== source) return false;
    if (auditStatus && inv.audit?.status !== auditStatus) return false;
    return true;
  });

  res.json({ invoices: filtered, is_live: isLive });
});

app.get('/api/invoices/:id', (req: Request, res: Response) => {
  const { invoices: activeInvoices } = getActiveInvoices(req);
  const found = activeInvoices.find((inv) => inv.id === req.params.id);
  if (!found) {
    res.status(404).json({ error: 'Invoice not found' });
    return;
  }
  res.json(found);
});

app.post('/api/invoices', requireAuth, (req: Request, res: Response) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const invoiceNumber =
    typeof body.invoice_number === 'string' && body.invoice_number.trim()
      ? body.invoice_number.trim()
      : `INV-${generateId().slice(0, 6).toUpperCase()}`;
  const supplierName =
    typeof body.supplier_name === 'string' && body.supplier_name.trim()
      ? body.supplier_name.trim()
      : '';
  if (!supplierName) {
    res.status(400).json({ error: 'Supplier name is required' });
    return;
  }

  const rawDate = typeof body.invoice_date === 'string' ? body.invoice_date.trim() : '';
  const invoiceDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
    ? rawDate
    : new Date().toISOString().slice(0, 10);
  const currency =
    typeof body.currency === 'string' && /^[A-Z]{3}$/.test(body.currency.trim())
      ? body.currency.trim()
      : 'INR';
  const grandTotal = Number(body.grand_total);
  if (!Number.isFinite(grandTotal) || grandTotal < 0) {
    res.status(400).json({ error: 'Valid grand total is required' });
    return;
  }

  const subtotal =
    body.subtotal != null && body.subtotal !== '' && Number.isFinite(Number(body.subtotal))
      ? Number(body.subtotal)
      : null;
  const taxAmount =
    body.tax_amount != null && body.tax_amount !== '' && Number.isFinite(Number(body.tax_amount))
      ? Number(body.tax_amount)
      : null;
  const paymentStatus =
    typeof body.payment_status === 'string' &&
    ['paid', 'pending', 'unknown'].includes(body.payment_status)
      ? body.payment_status
      : 'pending';

  const items = Array.isArray(body.items)
    ? body.items
        .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
        .map((it) => ({
          name: String(it.name || 'Line item').trim() || 'Line item',
          quantity:
            it.quantity != null && Number.isFinite(Number(it.quantity))
              ? Number(it.quantity)
              : null,
          unit: typeof it.unit === 'string' && it.unit.trim() ? it.unit.trim() : null,
          unit_price:
            it.unit_price != null && Number.isFinite(Number(it.unit_price))
              ? Number(it.unit_price)
              : null,
          total:
            it.total != null && Number.isFinite(Number(it.total)) ? Number(it.total) : null,
        }))
    : [];

  const newId = `inv-${generateId().slice(0, 10)}`;
  const record = enrichAuditChecks(
    {
      id: newId,
      invoice_number: invoiceNumber,
      invoice_date: invoiceDate,
      due_date:
        typeof body.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.due_date.trim())
          ? body.due_date.trim()
          : undefined,
      currency,
      invoice_type: 'purchase',
      source: 'manual',
      supplier: {
        name: supplierName,
        gstin:
          typeof body.supplier_gstin === 'string' && body.supplier_gstin.trim()
            ? body.supplier_gstin.trim()
            : null,
      },
      buyer: {
        name:
          typeof body.buyer_name === 'string' && body.buyer_name.trim()
            ? body.buyer_name.trim()
            : null,
      },
      items,
      financials: {
        subtotal,
        discount: null,
        taxable_amount: subtotal,
        tax_amount: taxAmount,
        cgst: null,
        sgst: null,
        igst: null,
        grand_total: grandTotal,
      },
      payment: { status: paymentStatus },
      audit: {
        status: 'verified',
        findings: [],
        potential_loss: 0,
      },
      missing_fields: [],
      synthetic: false,
    },
    liveInvoices
  );

  liveInvoices.unshift(record);
  saveLiveInvoices(liveInvoices);
  res.status(201).json(record);
});

app.patch('/api/invoices/:id', requireAuth, (req: Request, res: Response) => {
  const idx = liveInvoices.findIndex((inv) => inv.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Invoice not found' });
    return;
  }
  const found = liveInvoices[idx];
  const body = (req.body || {}) as Record<string, unknown>;
  const { payment_status, audit_status, finding_note } = body;

  if (typeof payment_status === 'string') {
    if (!['paid', 'pending', 'unknown'].includes(payment_status)) {
      res.status(400).json({ error: 'Invalid payment status' });
      return;
    }
    found.payment = { ...found.payment, status: payment_status };
  }

  if (typeof audit_status === 'string') {
    if (!['verified', 'warning', 'critical', 'review'].includes(audit_status)) {
      res.status(400).json({ error: 'Invalid audit status' });
      return;
    }
    found.audit = { ...found.audit, status: audit_status };
  }

  if (typeof finding_note === 'string' && finding_note.trim()) {
    const existing = Array.isArray(found.audit?.findings)
      ? found.audit.findings.filter(Boolean)
      : [];
    found.audit = {
      ...found.audit,
      findings: [...existing, finding_note.trim()],
    };
  }

  let detailsEdited = false;
  if (typeof body.invoice_number === 'string' && body.invoice_number.trim()) {
    found.invoice_number = body.invoice_number.trim();
    detailsEdited = true;
  }
  if (typeof body.invoice_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.invoice_date.trim())) {
    found.invoice_date = body.invoice_date.trim();
    detailsEdited = true;
  }
  if (typeof body.due_date === 'string') {
    found.due_date = /^\d{4}-\d{2}-\d{2}$/.test(body.due_date.trim())
      ? body.due_date.trim()
      : undefined;
  }
  if (typeof body.currency === 'string' && /^[A-Z]{3}$/.test(body.currency.trim())) {
    found.currency = body.currency.trim();
  }
  if (typeof body.supplier_name === 'string' && body.supplier_name.trim()) {
    found.supplier = { ...found.supplier, name: body.supplier_name.trim() };
    detailsEdited = true;
  }
  if (body.supplier_gstin !== undefined) {
    found.supplier = {
      ...found.supplier,
      gstin:
        typeof body.supplier_gstin === 'string' && body.supplier_gstin.trim()
          ? body.supplier_gstin.trim()
          : null,
    };
  }
  if (body.grand_total !== undefined && Number.isFinite(Number(body.grand_total))) {
    found.financials = {
      ...found.financials,
      grand_total: Number(body.grand_total),
    };
    detailsEdited = true;
  }
  if (body.subtotal !== undefined) {
    found.financials = {
      ...found.financials,
      subtotal:
        body.subtotal === null || body.subtotal === ''
          ? null
          : Number.isFinite(Number(body.subtotal))
            ? Number(body.subtotal)
            : found.financials.subtotal,
    };
    detailsEdited = true;
  }
  if (body.tax_amount !== undefined) {
    found.financials = {
      ...found.financials,
      tax_amount:
        body.tax_amount === null || body.tax_amount === ''
          ? null
          : Number.isFinite(Number(body.tax_amount))
            ? Number(body.tax_amount)
            : found.financials.tax_amount,
    };
    detailsEdited = true;
  }
  if (Array.isArray(body.items)) {
    found.items = body.items
      .filter((it): it is Record<string, unknown> => Boolean(it && typeof it === 'object'))
      .map((it) => ({
        name: String(it.name || 'Line item').trim() || 'Line item',
        quantity:
          it.quantity != null && Number.isFinite(Number(it.quantity))
            ? Number(it.quantity)
            : null,
        unit: typeof it.unit === 'string' && it.unit.trim() ? it.unit.trim() : null,
        unit_price:
          it.unit_price != null && Number.isFinite(Number(it.unit_price))
            ? Number(it.unit_price)
            : null,
        total: it.total != null && Number.isFinite(Number(it.total)) ? Number(it.total) : null,
      }));
  }

  if (detailsEdited && typeof audit_status !== 'string') {
    liveInvoices[idx] = enrichAuditChecks(found, liveInvoices);
  }
  saveLiveInvoices(liveInvoices);

  res.json(liveInvoices[idx]);
});

app.delete('/api/invoices/:id', requireAuth, (req: Request, res: Response) => {
  const idx = liveInvoices.findIndex((inv) => inv.id === req.params.id);
  if (idx === -1) {
    res.status(404).json({ error: 'Invoice not found' });
    return;
  }
  const removed = liveInvoices.splice(idx, 1)[0];
  for (const [hash, id] of fileHashMap.entries()) {
    if (id === removed.id) {
      fileHashMap.delete(hash);
    }
  }
  saveLiveInvoices(liveInvoices);
  res.json({ success: true });
});

app.get('/api/dashboard', (req: Request, res: Response) => {
  const { invoices: activeInvoices, isLive } = getActiveInvoices(req);
  const byCurrency = new Map<
    string,
    {
      currency: string;
      count: number;
      total: number;
      tax: number;
      gst: number;
      flagged: number;
      potential_loss: number;
    }
  >();

  for (const inv of activeInvoices) {
    const cur = inv.currency || 'INR';
    const entry = byCurrency.get(cur) || {
      currency: cur,
      count: 0,
      total: 0,
      tax: 0,
      gst: 0,
      flagged: 0,
      potential_loss: 0,
    };
    const gst =
      Number(inv.financials?.cgst || 0) +
      Number(inv.financials?.sgst || 0) +
      Number(inv.financials?.igst || 0);
    const hasGst =
      inv.financials?.cgst != null ||
      inv.financials?.sgst != null ||
      inv.financials?.igst != null;
    const tax = hasGst ? gst : Number(inv.financials?.tax_amount || 0);

    entry.count += 1;
    entry.total += Number(inv.financials?.grand_total || 0);
    entry.gst += gst;
    entry.tax += tax;
    if (inv.audit?.status !== 'verified') {
      entry.flagged += 1;
      entry.potential_loss += Number(inv.audit?.potential_loss || 0);
    }
    byCurrency.set(cur, entry);
  }

  res.json({
    currencies: Array.from(byCurrency.values()),
    invoice_count: activeInvoices.length,
    is_live: isLive,
  });
});

async function handleInvoiceUpload(req: Request, res: Response): Promise<void> {
  const filesMap = req.files as Record<string, Express.Multer.File[]> | undefined;
  const uploadedFiles = [...(filesMap?.file || []), ...(filesMap?.files || [])];

  if (uploadedFiles.length === 0) {
    res.status(400).json({ error: 'Select a PDF, JPEG, PNG or WebP image' });
    return;
  }

  const requestedEngine =
    typeof req.body?.engine === 'string' ? req.body.engine : 'auto';
  const n8nInvoiceUrl = (process.env.N8N_INVOICE_ANALYSIS_WEBHOOK || '').trim();
  const n8nBulkUrl = (process.env.N8N_BULK_ANALYSIS_WEBHOOK || '').trim();
  const timeoutSecRaw = Number.parseInt(env('N8N_TIMEOUT_SECONDS', '300'), 10);
  const timeoutSec =
    Number.isFinite(timeoutSecRaw) && timeoutSecRaw >= 1 && timeoutSecRaw <= 900
      ? timeoutSecRaw
      : 300;
  const workspaceId = env('WORKSPACE_ID', 'owner');
  const workspaceUser = env('WORKSPACE_USER', 'workspace-owner');

  const results: Array<Record<string, unknown>> = [];

  for (const file of uploadedFiles) {
    const result: Record<string, unknown> = {
      name: file.originalname,
      status: 'failed',
    };

    try {
      const mime = validateDocument(file.buffer);
      const digest = crypto.createHash('sha256').update(file.buffer).digest('hex');

      const existingId = fileHashMap.get(digest);
      if (existingId && liveInvoices.some((inv) => inv.id === existingId)) {
        result.status = 'existing';
        result.invoice_id = existingId;
        result.message = 'Identical document already imported in workspace';
        results.push(result);
        continue;
      }

      const targetWebhook =
        uploadedFiles.length > 1 && n8nBulkUrl ? n8nBulkUrl : n8nInvoiceUrl;

      const useN8n =
        n8nEnabled &&
        (requestedEngine === 'n8n' ||
          (requestedEngine === 'auto' && Boolean(targetWebhook)));

      const requestId = generateId();
      let rawEnvelope: unknown;
      let engineUsed: 'n8n' | 'gemini';

      if (useN8n) {
        if (!targetWebhook) {
          result.error =
            'N8N_INVOICE_ANALYSIS_WEBHOOK is not configured. Switch extraction mode to Gemini AI or configure n8n.';
          results.push(result);
          continue;
        }
        rawEnvelope = await postInvoiceToN8n(
          {
            timeoutMs: timeoutSec * 1000,
            secret: process.env.N8N_WEBHOOK_SECRET || process.env.N8N_API_KEY || '',
            apiKey: process.env.N8N_API_KEY || '',
            baseUrl: process.env.N8N_BASE_URL || '',
            invoiceWebhookUrl: targetWebhook,
            allowHttp,
          },
          file.originalname,
          file.buffer,
          mime,
          {
            request_id: requestId,
            user_id: workspaceUser,
            business_id: workspaceId,
            source: uploadedFiles.length > 1 ? 'bulk' : 'manual',
            ticket_id: requestId,
            title: 'Invoice Image Analysis',
            description: 'Extract invoice information for human review.',
          }
        );
        engineUsed = 'n8n';
      } else {
        rawEnvelope = await extractInvoiceWithGemini(
          file.originalname,
          file.buffer,
          mime,
          requestId
        );
        engineUsed = 'gemini';
      }

      // Support batch array responses from bulk n8n webhooks as well as single envelope responses
      const envelopeObj = rawEnvelope as Record<string, unknown> | null;
      if (
        envelopeObj &&
        Array.isArray(envelopeObj.invoices) &&
        !envelopeObj.invoice &&
        envelopeObj.invoices.length > 0
      ) {
        const first = envelopeObj.invoices[0] as Record<string, unknown>;
        rawEnvelope =
          first && 'invoice' in first
            ? { success: true, request_id: requestId, ...first }
            : { success: true, request_id: requestId, invoice: first };
      }

      const normalized = normalizeEnvelope(rawEnvelope, requestId);
      const analysis = validateEnvelope(normalized, requestId);

      const newId = `inv-${generateId().slice(0, 10)}`;
      const record = enrichAuditChecks(
        toInvoiceRecord(
          newId,
          analysis,
          uploadedFiles.length > 1 ? 'bulk' : 'manual'
        ),
        liveInvoices
      );
      liveInvoices.unshift(record);
      fileHashMap.set(digest, newId);
      saveLiveInvoices(liveInvoices);

      result.status = 'saved';
      result.engine = engineUsed;
      result.invoice_id = newId;
      result.message =
        engineUsed === 'n8n'
          ? 'Analysed via n8n workflow and saved to inbox'
          : 'Analysed via Gemini AI and saved to inbox';
      result.invoice = record;
    } catch (err) {
      result.error = err instanceof Error ? err.message : 'Upload processing failed';
    }

    results.push(result);
  }

  res.json({ results, demo: demoMode });
}

const uploadRoute = (req: Request, res: Response) => {
  uploadMiddleware(req, res, (err) => {
    if (err) {
      res.status(400).json({ error: 'Invalid upload or file exceeds size limit' });
      return;
    }
    void handleInvoiceUpload(req, res);
  });
};

app.post('/api/invoices/upload', requireAuth, uploadRoute);
app.post('/api/invoices/bulk-upload', requireAuth, uploadRoute);

app.get('/api/email-history', (_req: Request, res: Response) => {
  res.json({ history: emailSyncHistory });
});

app.post('/api/invoices/sync-email', requireAuth, async (req: Request, res: Response) => {
  if (!n8nEnabled) {
    res.status(400).json({
      error: 'Email automation via n8n is currently turned off.',
    });
    return;
  }
  const emailWebhook = (process.env.N8N_EMAIL_FETCH_WEBHOOK || '').trim();
  if (!emailWebhook) {
    res.status(503).json({
      error:
        'N8N_EMAIL_FETCH_WEBHOOK is not configured. Configure the n8n Gmail fetch webhook in environment settings to sync emails.',
    });
    return;
  }

  const requestId = generateId();
  const maxEmails = Number(req.body?.max_emails || 20);
  const dateFrom = req.body?.date_from || null;
  const dateTo = req.body?.date_to || null;

  try {
    const raw = (await postJsonToN8n(
      emailWebhook,
      process.env.N8N_WEBHOOK_SECRET || process.env.N8N_API_KEY || '',
      {
        request_id: requestId,
        user_id: env('WORKSPACE_USER', 'workspace-owner'),
        business_id: env('WORKSPACE_ID', 'owner'),
        source: 'gmail',
        max_emails: Number.isFinite(maxEmails) ? maxEmails : 20,
        unread_only: Boolean(req.body?.unread_only),
        date_from: dateFrom,
        date_to: dateTo,
      },
      allowHttp
    )) as Record<string, unknown>;

    const items = Array.isArray(raw?.invoices) ? raw.invoices : [];
    let imported = 0;

    for (const item of items) {
      try {
        const candidate =
          item && typeof item === 'object' && 'invoice' in item
            ? { success: true, request_id: requestId, ...(item as Record<string, unknown>) }
            : { success: true, request_id: requestId, invoice: item };
        const normalized = normalizeEnvelope(candidate, requestId);
        const analysis = validateEnvelope(normalized, requestId);
        const newId = `gmail-${generateId().slice(0, 8)}`;
        liveInvoices.unshift(
          enrichAuditChecks(toInvoiceRecord(newId, analysis, 'gmail'), liveInvoices)
        );
        imported++;
      } catch {
        // Skip invalid individual email attachment
      }
    }
    if (imported > 0) saveLiveInvoices(liveInvoices);

    const entry = {
      id: requestId,
      timestamp: new Date().toISOString(),
      status: 'success' as const,
      imported,
      message: `Synced ${imported} invoice(s) from n8n email workflow`,
    };
    emailSyncHistory.unshift(entry);
    res.json({ success: true, imported, entry });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Email sync failed';
    emailSyncHistory.unshift({
      id: requestId,
      timestamp: new Date().toISOString(),
      status: 'error',
      imported: 0,
      message: msg,
    });
    res.status(502).json({ error: msg });
  }
});

app.post('/api/chat', requireAuth, async (req: Request, res: Response) => {
  const rawMsg = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const rawAttachment = req.body?.attachment as
    | { base64?: string; filename?: string }
    | undefined;

  let chatAttachment: ChatAttachment | undefined;
  if (rawAttachment && typeof rawAttachment.base64 === 'string' && rawAttachment.base64.trim()) {
    const cleanedBase64 = rawAttachment.base64.replace(/^data:[^;]+;base64,/, '').trim();
    const buf = Buffer.from(cleanedBase64, 'base64');
    if (buf.length > maxUploadMb * 1024 * 1024) {
      res.status(400).json({ error: `Attachment exceeds ${maxUploadMb} MB limit` });
      return;
    }
    try {
      const validatedMime = validateDocument(buf);
      chatAttachment = {
        mimeType: validatedMime,
        dataBase64: buf.toString('base64'),
        filename: typeof rawAttachment.filename === 'string' ? rawAttachment.filename : undefined,
      };
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Unsupported attachment format',
      });
      return;
    }
  }

  const message =
    rawMsg ||
    (chatAttachment
      ? 'Analyze this invoice photo, extract key totals and line items, and check for any discrepancies.'
      : '');
  if (!message) {
    res.status(400).json({ error: 'Message or invoice photo is required' });
    return;
  }

  const history = Array.isArray(req.body?.history)
    ? (req.body.history as ChatTurn[]).filter(
        (t) =>
          (t.role === 'user' || t.role === 'assistant') &&
          typeof t.content === 'string'
      )
    : [];

  const requestedEngine =
    typeof req.body?.engine === 'string' ? req.body.engine : 'gemini';
  const n8nChatUrl = (process.env.N8N_CHAT_WEBHOOK || '').trim();
  const useN8n =
    n8nEnabled &&
    !chatAttachment &&
    (requestedEngine === 'n8n' ||
      (requestedEngine === 'auto' && Boolean(n8nChatUrl)));

  try {
    if (useN8n) {
      if (!n8nChatUrl) {
        res.status(400).json({
          error: 'N8N_CHAT_WEBHOOK is not configured. Switch chat engine to Gemini AI.',
        });
        return;
      }
      try {
        const requestId = generateId();
        const raw = (await postJsonToN8n(
          n8nChatUrl,
          process.env.N8N_WEBHOOK_SECRET || process.env.N8N_API_KEY || '',
          {
            request_id: requestId,
            user_id: env('WORKSPACE_USER', 'workspace-owner'),
            business_id: env('WORKSPACE_ID', 'owner'),
            session_id: typeof req.body?.session_id === 'string' ? req.body.session_id : 'default',
            message,
            context: { currency: 'INR', date_from: null, date_to: null },
          },
          allowHttp
        )) as Record<string, unknown>;

        res.json({
          success: true,
          engine: 'n8n',
          answer: String(raw?.answer || 'No answer returned from n8n workflow.'),
          sources: Array.isArray(raw?.sources) ? raw.sources : [],
          suggested_questions: Array.isArray(raw?.suggested_questions)
            ? raw.suggested_questions
            : [],
        });
        return;
      } catch (n8nErr) {
        if (requestedEngine === 'n8n' || !isGeminiConfigured()) {
          throw n8nErr;
        }
        // In auto mode, gracefully fall back to built-in Gemini AI if n8n chat is unreachable
      }
    }

    const chatPool = resolveLivePoolWithFallback(req.body?.invoices);
    const aiReply = await chatWithInvoices(
      message,
      history,
      chatPool,
      chatAttachment
    );
    res.json({
      success: true,
      engine: 'gemini',
      answer: aiReply.answer,
      sources: aiReply.sources,
      suggested_questions: aiReply.suggested_questions,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI chat request failed';
    res.status(502).json({ error: msg });
  }
});

app.post('/api/suppliers/analyse', requireAuth, async (req: Request, res: Response) => {
  const n8nSupplierUrl = (process.env.N8N_SUPPLIER_ANALYSIS_WEBHOOK || '').trim();
  const product = typeof req.body?.product === 'string' ? req.body.product.trim() : '';

  try {
    if (n8nEnabled && n8nSupplierUrl) {
      try {
        const requestId = generateId();
        const raw = (await postJsonToN8n(
          n8nSupplierUrl,
          process.env.N8N_WEBHOOK_SECRET || process.env.N8N_API_KEY || '',
          {
            request_id: requestId,
            user_id: env('WORKSPACE_USER', 'workspace-owner'),
            business_id: env('WORKSPACE_ID', 'owner'),
            product: product || null,
            date_from: req.body?.date_from || null,
            date_to: req.body?.date_to || null,
          },
          allowHttp
        )) as Record<string, unknown>;

        res.json({
          success: true,
          engine: 'n8n',
          message: String(raw?.analysis || 'Supplier analysis completed via n8n.'),
          comparisons: Array.isArray(raw?.comparisons) ? raw.comparisons : [],
        });
        return;
      } catch (err) {
        if (!isGeminiConfigured()) throw err;
      }
    }

    const supPool = resolveLivePoolWithFallback(req.body?.invoices);
    const analysis = await analyseSuppliersWithGemini(supPool, product);
    res.json({
      success: true,
      engine: 'gemini',
      message: analysis,
    });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Supplier analysis failed',
    });
  }
});

app.post('/api/reports/generate', async (req: Request, res: Response) => {
  const n8nReportUrl = (process.env.N8N_REPORT_WEBHOOK || '').trim();
  const { invoices: activeInvoices, isLive } = getActiveInvoices(req);
  const reportPool = isLive
    ? resolveLivePoolWithFallback(req.body?.invoices)
    : activeInvoices;

  try {
    const report = generateDemoReport(reportPool, {
      ...(req.body || {}),
      is_live: isLive,
    });
    if (n8nEnabled && n8nReportUrl && req.body?.use_n8n === true) {
      const requestId = generateId();
      const raw = (await postJsonToN8n(
        n8nReportUrl,
        process.env.N8N_WEBHOOK_SECRET || process.env.N8N_API_KEY || '',
        {
          request_id: requestId,
          user_id: env('WORKSPACE_USER', 'workspace-owner'),
          business_id: env('WORKSPACE_ID', 'owner'),
          report_type: req.body?.type,
          date_from: req.body?.date_from || null,
          date_to: req.body?.date_to || null,
          statistics: { invoice_count: activeInvoices.length },
        },
        allowHttp
      )) as Record<string, unknown>;
      res.json({
        success: true,
        engine: 'n8n',
        is_live: isLive,
        title: String(raw?.title || report.title),
        markdown: String(raw?.markdown || report.markdown),
        summary: report.summary,
        columns: report.columns,
        rows: report.rows,
      });
      return;
    }

    res.json({
      success: true,
      engine: 'deterministic',
      is_live: isLive,
      title: report.title,
      markdown: report.markdown,
      summary: report.summary,
      columns: report.columns,
      rows: report.rows,
    });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Invalid report request',
    });
  }
});

app.use('/api', (_req: Request, res: Response) => {
  res.status(404).json({ error: 'Endpoint not found' });
});

async function startServer(): Promise<void> {
  if (!isVercel && process.env.NODE_ENV !== 'production') {
    const vitePkg = 'vite';
    const { createServer: createViteServer } = await import(vitePkg);
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });

    // Vite 8 still injects /@vite/client with a fallback WebSocket to port 24678
    // even when hmr/ws are false; serve a zero-WebSocket shim with style helpers.
    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(`const sheetsMap = new Map();

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}

export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

export function injectQuery(url) {
  return url;
}

export class ErrorOverlay {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const clientDir = path.resolve(process.cwd(), 'dist/client');
    app.use(express.static(clientDir));
    app.get('/{*splat}', (_req: Request, res: Response) => {
      const indexFile = path.join(clientDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Client build missing');
      }
    });
  }

  const port = Number.parseInt(env('PORT', '3000'), 10) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(
      `AuditGuard listening on http://0.0.0.0:${port} (gemini=${isGeminiConfigured()})`
    );
  });
}

if (!isVercel) {
  void startServer();
}

export default app;
