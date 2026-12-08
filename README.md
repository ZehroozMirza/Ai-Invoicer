# AuditGuard AI

**Stop Invoice Leakage Before Payment Runs — Multimodal AI Invoice Extraction, Financial Auditing & Spend Intelligence**

AuditGuard AI is a full-stack TypeScript web application (**Express + React 19 + Vite + Tailwind CSS v4 + Google Gemini `@google/genai`**) built for businesses, finance teams, and procurement leads who receive invoices across camera photos, scanned PDFs, and multi-currency vendor statements.

---

## The Business Problem

Small and mid-sized businesses lose significant margin every quarter to invisible accounts-payable friction and billing errors:

1. **Manual Data Entry Bottlenecks**: Invoices arrive as phone photos, skewed scans, PDFs, and foreign-currency SaaS receipts (`INR`, `USD`, `EUR`, `GBP`, `AED`). Keying line items, GSTINs, and tax splits into spreadsheets wastes hours every week.
2. **Silent Financial Leakage**:
   - **Duplicate Billing**: Vendors accidentally (or repeatedly) submit the same invoice number twice.
   - **Arithmetic & Tax Mismatches**: Printed grand totals do not match `subtotal - discount + tax` (`CGST / SGST / IGST` or generic tax), or tax credits are lost due to missing GSTINs.
   - **Unnoticed Unit-Price Creep**: The same raw materials or SKUs are billed at higher unit prices across different invoices or suppliers without procurement noticing.
3. **Heavy Infrastructure Barriers**: Many AI invoice tools require complex workflow orchestrators, external webhook pipelines, and database clusters before a team can scan a single receipt.

---

## How AuditGuard AI Fixes It

AuditGuard AI pairs **multimodal Gemini Vision extraction** with **deterministic financial verification** in a single, ready-to-run full-stack app requiring **only a `GEMINI_API_KEY`**:

- **Snap, Drop & Extract (`UploadView` + `src/ai/gemini.ts`)**: Capture invoice photos directly from a mobile camera or batch-upload JPEG, PNG, WebP, and PDF documents. Gemini (`gemini-4-hydrogen`) extracts structured invoice headers, supplier GSTINs, currency, itemized line items, and tax components into strict JSON.
- **Deterministic Audit Engine (`enrichAuditChecks` in `server.ts`)**: Never blindly trust LLM math—every extracted or manually entered invoice runs through deterministic server-side checks that automatically flag:
  - **Duplicate `(invoice_number, supplier)` records** across your workspace.
  - **Exact binary file duplicates** via SHA-256 content hashing.
  - **Arithmetic discrepancies** where `subtotal - discount + tax` diverges from `grand_total`, calculating exact financial exposure (`potential_loss`).
- **Dual-Mode Architecture (Instant Judge Preview + Clean Live Workspace)**:
  - **Public Preview Mode (Logged Out)**: Visitors, judges, and automated reviewers immediately explore a rich 18-invoice multi-currency dataset across the Dashboard, Invoice Inbox, Audit Queue, Suppliers, and Reports—no login wall blocking evaluation.
  - **Authenticated Live Workspace (Signed In)**: Clicking **Sign in** in the header switches cleanly out of preview mock data into your isolated live workspace to upload real photos, add/edit invoices, chat with Gemini AI, and generate live reports—with one-click buttons to load or clear sample records whenever needed. Passcodes are configured strictly via environment secrets (`WORKSPACE_USER` + `WORKSPACE_PASSWORD` or `WORKSPACE_USER_PASS`); self-serve UI registration/claiming is disabled.
- **Multimodal AI Financial Assistant (`ChatPanel`)**: Ask natural-language questions grounded strictly in your active workspace (`"Which invoices have calculation errors?"`, `"How much CGST was billed?"`), or **attach a new invoice photo right inside chat** to verify totals against historical records. Clickable invoice badges jump directly to the underlying invoice report.
- **Multi-Currency Supplier & Unit-Price Intelligence (`SuppliersView`)**: Automatically aggregates spend per `(supplier, currency)`, exposes cross-invoice **unit-price variance** per item, lets you drill into any supplier's invoices, and generates fast Gemini AI procurement risk analysis.
- **Instant Structured & Exportable Reports (`ReportsView` + `src/demo/report.ts`)**: Generates 6 financial reports (**Executive Summary**, **Monthly Expense**, **Supplier Comparison**, **Financial Leakage**, **GST Summary**, **Purchase Report**) with live KPI cards, structured tables, CSV download, Markdown export, clipboard copy, and print support.

---

## Architecture & Project Structure

```text
.
├── server.ts                         # Express API server, auth middleware, audit checks & Vite/static serving
├── api/
│   └── index.ts                      # Vercel serverless function entrypoint exporting the Express app
├── vercel.json                       # Vercel build, SPA rewrite & /api/* serverless routing configuration
├── src/
│   ├── ai/
│   │   └── gemini.ts                 # @google/genai (gemini-4-hydrogen) photo/PDF extraction, chat & supplier AI
│   ├── demo/
│   │   ├── seed.ts                   # 18 realistic multi-currency sample invoices & audit discrepancy cases
│   │   └── report.ts                 # Multi-currency deterministic report engine (tables + Markdown)
│   ├── invoices/
│   │   └── normalize.ts              # Flexible envelope normalization & strict schema validation
│   ├── validation/
│   │   └── document.ts               # Binary magic-byte inspection & image dimension guardrails
│   ├── integrations/
│   │   └── n8n.ts                    # Optional n8n webhook bridge (disabled by default) with SSRF guardrails
│   └── client/
│       ├── main.tsx                  # React 19 entry point
│       ├── index.css                 # Tailwind CSS v4 theme & typography tokens
│       ├── types.ts                  # Shared TypeScript domain interfaces
│       ├── api.ts                    # Typed fetch client + in-memory Bearer token session handling
│       ├── App.tsx                   # Hash-routed shell, Preview/Live switcher & Auth modal orchestration
│       └── components/
│           ├── LandingPage.tsx       # Problem/solution overview & workspace preview entry
│           ├── DashboardView.tsx     # Multi-currency KPI cards, monthly chart & financial alerts
│           ├── InvoicesView.tsx      # Searchable/sortable inbox, manual entry, quick pay/delete & CSV export
│           ├── InvoiceDetailView.tsx # Line items, GST breakdown, inline editor & audit resolution
│           ├── UploadView.tsx        # Mobile camera capture, image thumbnails & batch Gemini extraction
│           ├── AuditView.tsx         # Flagged exceptions queue & human verification workflow
│           ├── SuppliersView.tsx     # Per-currency spend concentration, unit-price variance & Gemini insights
│           ├── ReportsView.tsx       # Auto-refreshing structured tables, Markdown, CSV & print reports
│           ├── ChatPanel.tsx         # Slide-over multimodal Gemini AI financial assistant
│           ├── AuthModal.tsx         # Compact sign-in & first-run workspace passcode claim modal
│           ├── EmailView.tsx         # Optional n8n Gmail ingestion view (shown only when N8N_ENABLED=true)
│           ├── SettingsView.tsx      # Runtime diagnostics & AI capability readiness
│           └── StatusTag.tsx         # Semantic audit & payment status indicators
├── index.html                        # SPA entry HTML
├── package.json                      # Dependencies & scripts (dev, lint, build, start)
├── tsconfig.json                     # Client/shared TypeScript config
└── tsconfig.server.json              # Server TypeScript build config
```

> **Note on Repository History**: The active full-stack TypeScript runtime lives in `server.ts` and `src/`. Legacy Go source files and `workflows/` documentation from an earlier webhook prototype remain for reference; optional n8n automation is turned off by default (`N8N_ENABLED=false`) so the application runs end-to-end with Gemini AI alone.

---

## Security & Reliability Design

- **Server-Side Secret Isolation**: `GEMINI_API_KEY`, `SESSION_SECRET`, and optional webhook secrets are read strictly on the Express backend—never exposed to browser bundles or UI forms.
- **Protected Write & AI Compute Routes**: Public users can explore preview data freely (`GET /api/invoices`, `GET /api/dashboard`, `POST /api/reports/generate`), while uploads, manual creation, edits, deletes, AI chat, and supplier AI analysis enforce authenticated `Bearer` sessions (`requireAuth`).
- **Cryptographic Credential & Session Handling**: Credentials are read strictly from server environment variables (`WORKSPACE_USER` + `WORKSPACE_PASSWORD`/`WORKSPACE_USER_PASS`), compared using `crypto.timingSafeEqual` over SHA-256 digests, and session tokens are signed with HMAC-SHA256 and kept strictly in memory (never `localStorage`).
- **Pre-AI Binary Document Firewall**: Uploaded images and PDFs pass binary magic-byte signature verification (PDF, JPEG, PNG, WebP) and dimension bounds checks (`src/validation/document.ts`) before reaching `@google/genai`.
- **SSRF Protection on Optional Webhooks**: When optional n8n webhooks are enabled, outbound URLs are validated against private/loopback/metadata IP ranges in production (`src/integrations/n8n.ts`).

---

## Environment Variables

Only `GEMINI_API_KEY` is required for full AI capabilities.

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `GEMINI_API_KEY` | For AI features | — | Google Gemini API key (`@google/genai`, `gemini-4-hydrogen`) |
| `PORT` | No | `3000` | Express server port (`0.0.0.0`) |
| `APP_ENV` | No | `development` | `development` or `production` |
| `WORKSPACE_USER` | No | `owner` | Pre-configured sign-in username |
| `WORKSPACE_PASSWORD` | Yes (for sign-in) | — | Pre-configured sign-in password (`WORKSPACE_USER_PASS` is also supported) |
| `SESSION_SECRET` | Recommended | Derived from secrets | HMAC-SHA256 signing secret for Bearer tokens |
| `MAX_UPLOAD_MB` | No | `20` | Maximum invoice photo/PDF upload size in MB (`1`–`100`) |
| `N8N_ENABLED` | No | `false` | Set `true` only if routing extraction/chat/email sync to self-hosted n8n webhooks |

---

## API Reference

### Public Preview & Auth Endpoints
| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Runtime, Gemini readiness, upload limits, and optional n8n status |
| `GET` | `/api/auth/status` | Auth session state (`authenticated`, `username`, `setupRequired`) |
| `POST` | `/api/auth/login` | Verifies env credentials and returns a signed 24-hour Bearer token |
| `GET` | `/api/dashboard` | Multi-currency spend, tax, flagged count, and exposure (preview if signed out, live if signed in) |
| `GET` | `/api/invoices` | Lists active invoices (`is_live: true/false`) with `search`, `source`, `audit` filters |
| `GET` | `/api/invoices/:id` | Retrieves single invoice detail, line items, and audit findings |
| `POST` | `/api/reports/generate` | Generates structured report data + Markdown across all 6 financial report types |

### Authenticated Live Workspace Endpoints (`Authorization: Bearer <token>`)
| Method | Path | Description |
| :--- | :--- | :--- |
| `POST` | `/api/invoices` | Creates a manual invoice and runs arithmetic + duplicate audit checks |
| `PATCH` | `/api/invoices/:id` | Updates payment/audit status, notes, supplier/totals, or line items |
| `DELETE` | `/api/invoices/:id` | Deletes an invoice and clears its binary deduplication hash |
| `POST` | `/api/invoices/upload` | Validates and extracts single invoice photo/PDF via Gemini AI |
| `POST` | `/api/invoices/bulk-upload` | Batch invoice extraction (up to 25 files) with SHA-256 deduplication |
| `POST` | `/api/chat` | Multimodal Gemini AI assistant grounded on live invoices + attached invoice photos |
| `POST` | `/api/suppliers/analyse` | Generates Gemini AI spend concentration and pricing insights |
| `POST` | `/api/workspace/sync` | Re-hydrates live workspace invoices across serverless cold starts |
| `POST` | `/api/workspace/load-sample` | Imports the 18 sample invoices into the live workspace for testing |
| `POST` | `/api/workspace/clear` | Clears all invoices from the live workspace |

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env
# Set GEMINI_API_KEY=your_key_here in .env

# 3. Start full-stack dev server (Express API + Vite React SPA on port 3000)
npm run dev

# 4. Type-check client and server
npm run lint

# 5. Build production bundles
npm run build

# 6. Start production server
npm start
```

---

## Deploying to Vercel

AuditGuard AI includes `vercel.json` and `api/index.ts` for zero-config full-stack deployment on Vercel:

1. Push this repository to GitHub and import it in Vercel (**Framework Preset**: `Other` / `Vite`, **Build Command**: `npm run build`, **Output Directory**: `dist/client`).
2. Add Environment Variables in Vercel **Project Settings → Environment Variables**:
   - `GEMINI_API_KEY` — Your Gemini API key
   - `WORKSPACE_USER` — Sign-in username (e.g. `mirza`)
   - `WORKSPACE_PASSWORD` (or `WORKSPACE_USER_PASS`) — Sign-in password
   - `SESSION_SECRET` — Random 32+ character signing string
3. Deploy. Static assets and bundled images serve from Vercel CDN, `/api/*` runs as a Node serverless function, and live workspace records sync automatically across requests.
