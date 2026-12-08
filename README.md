# AuditGuard AI

**Multimodal AI Invoice Intelligence, Financial Audit & Spend Workspace**

AuditGuard AI is a full-stack TypeScript web application built with **Express**, **React 19**, **Vite**, **Tailwind CSS v4**, and **Google Gemini (`@google/genai`)**. It combines instant public exploration of a pre-seeded multi-currency invoice dataset with an authenticated workspace for live invoice photo/PDF extraction, multimodal AI chat, arithmetic & duplicate audit detection, supplier spend comparison, and Markdown report generation.

---

## Key Capabilities

### 1. Public Mock-Data Preview + Optional Workspace Sign-In
- **Instant Open Exploration**: Anyone visiting the app (including automated reviewers and evaluators) can inspect the landing page, multi-currency financial dashboard, 18 pre-seeded sample invoices (`INR`, `USD`, `EUR`, `AED`), flagged audit findings, supplier comparison matrix, and deterministic report generator without logging in.
- **Unobtrusive Header Sign-In**: A compact **Sign in** button in the top navigation bar (and sidebar footer) unlocks write & AI-compute features:
  - **First-Run Passcode Claim**: When `WORKSPACE_PASSWORD` is not set in environment variables, the first user can claim workspace ownership once via `/api/auth/claim`, which hashes the passcode using Node's `crypto.scryptSync` with a random 16-byte salt.
  - **Env-Configured Credentials**: Set `WORKSPACE_USER` and `WORKSPACE_PASSWORD` in environment secrets to lock sign-in to pre-configured credentials.
  - **Session Security**: Uses HMAC-SHA256 signed Bearer tokens (`SESSION_SECRET` or ephemeral per-boot random 256-bit key) held strictly in client memory rather than `localStorage`.

### 2. Multimodal Gemini AI Invoice Extraction & Auditing
- **Camera Capture & Drag-and-Drop**: Upload single or batch invoice images (`JPEG`, `PNG`, `WebP`) or `PDF` documents, or capture directly on mobile cameras.
- **Magic-Byte & Dimension Validation** (`src/validation/document.ts`): Verifies actual file signatures (PDF `%PDF-`, JPEG SOI/SOF markers, PNG IHDR chunks, WebP RIFF/VP8 chunks) and prevents decompression/oversized dimension payloads before invoking AI.
- **SHA-256 Deduplication**: Detects identical binary files via SHA-256 digest and links back to the existing record instead of duplicating entries.
- **Structured Extraction (`src/ai/gemini.ts`)**: Uses `gemini-4-hydrogen` (`ThinkingLevel.LOW`) with strict JSON Schema output to extract invoice numbers, dates, currency, supplier details/GSTIN, itemized line items, taxes (`CGST`, `SGST`, `IGST`, `tax_amount`), and preliminary audit observations.
- **Deterministic Post-Processing (`server.ts` & `src/invoices/normalize.ts`)**:
  - Normalizes flexible payload shapes and enforces finite numbers and ISO dates.
  - Runs `enrichAuditChecks` to flag duplicate `(invoice_number, supplier)` records and arithmetic mismatches (`subtotal - discount + tax != grand_total`).

### 3. Multimodal AI Financial Assistant (`ChatPanel`)
- **Workspace-Grounded Q&A**: Answers questions across all loaded invoices with exact currency formatting and clickable invoice source chips that navigate directly to the referenced record.
- **Attach Invoice Photos in Chat**: Users can attach an invoice image or PDF directly inside the chat drawer to extract totals, verify line items, or compare prices against existing workspace invoices.

### 4. Manual Entry, Inline Editing & Supplier Analytics
- **Manual Invoice Creation & Full Editing**: Create invoices manually via `POST /api/invoices` or edit invoice numbers, dates, supplier names/GSTINs, line items, and totals inline via `PATCH /api/invoices/:id` (automatically re-running audit math and duplicate checks).
- **Supplier Spend & Unit-Price Comparison**: Aggregates supplier spend, invoice counts, and flagged exposure across currencies, with optional Gemini AI procurement risk commentary.
- **Deterministic Financial Reports**: Generates downloadable/printable Markdown executive summaries, audit exception reports, GST tax summaries, and supplier scorecards (`src/demo/report.ts`).

### 5. Optional n8n Workflow Integration (Disabled by Default)
- AuditGuard AI requires **only `GEMINI_API_KEY`** out of the box (`N8N_ENABLED=false` by default).
- When `N8N_ENABLED=true` and webhook URLs are configured, uploads, chat, supplier analysis, email sync, and report generation can optionally route through self-hosted n8n webhooks (`src/integrations/n8n.ts`) with SSRF URL validation and HMAC webhook signing (`N8N_WEBHOOK_SECRET`).

---

## Architecture & Project Structure

```text
.
├── server.ts                        # Express API server, auth middleware, Vite dev & prod static serving
├── src/
│   ├── ai/
│   │   └── gemini.ts                # @google/genai client (gemini-4-hydrogen) for extraction, chat, suppliers
│   ├── demo/
│   │   ├── seed.ts                  # 18 realistic multi-currency sample invoices & audit edge cases
│   │   └── report.ts                # Deterministic Markdown financial & audit report builder
│   ├── invoices/
│   │   └── normalize.ts             # Envelope normalization & schema validation
│   ├── validation/
│   │   └── document.ts              # Magic-byte sniffing & image dimension guardrails
│   ├── integrations/
│   │   └── n8n.ts                   # Optional webhook client with private-host SSRF protection
│   └── client/
│       ├── main.tsx                 # React 19 entry point
│       ├── index.css                # Tailwind CSS v4 theme & design tokens
│       ├── types.ts                 # Shared TypeScript interfaces
│       ├── api.ts                   # Typed fetch client + in-memory Bearer session management
│       ├── App.tsx                  # Hash-routed shell, header login trigger & view orchestration
│       └── components/
│           ├── LandingPage.tsx      # Product overview & workspace preview entry
│           ├── DashboardView.tsx    # Multi-currency KPI summary & recent audit highlights
│           ├── InvoicesView.tsx     # Searchable inbox, filters & manual invoice modal
│           ├── InvoiceDetailView.tsx# Line items, tax breakdown, inline editor & audit actions
│           ├── UploadView.tsx       # Camera/photo/PDF dropzone & batch Gemini extraction results
│           ├── AuditView.tsx        # Flagged exceptions queue & resolution workflow
│           ├── SuppliersView.tsx    # Supplier concentration metrics & Gemini spend analysis
│           ├── ReportsView.tsx      # On-demand Markdown report generator
│           ├── EmailView.tsx        # Optional n8n Gmail sync view
│           ├── SettingsView.tsx     # Runtime engine, security & optional n8n diagnostics
│           ├── ChatPanel.tsx        # Slide-over multimodal Gemini AI financial assistant
│           ├── AuthModal.tsx        # Compact sign-in & first-run workspace passcode claim modal
│           └── StatusTag.tsx        # Audit & payment status badges
├── index.html                       # SPA root document
├── package.json                     # Runtime dependencies & build scripts
├── tsconfig.json                    # Client & shared TypeScript configuration
└── tsconfig.server.json             # Production server compilation configuration
```

---

## Environment Variables

Configure secrets in `.env` (or **Settings > Secrets** in AI Studio). Only `GEMINI_API_KEY` is needed for full AI functionality.

| Variable | Required | Default | Purpose |
| :--- | :--- | :--- | :--- |
| `GEMINI_API_KEY` | For AI features | — | Server-side API key for `@google/genai` (`gemini-4-hydrogen`) photo extraction, multimodal chat, and supplier analysis |
| `PORT` | No | `3000` | HTTP server port (`0.0.0.0`) |
| `APP_ENV` | No | `development` | Environment mode (`development` enables Vite middleware & local HTTP n8n webhooks) |
| `WORKSPACE_USER` | No | `owner` | Pre-configured workspace username |
| `WORKSPACE_PASSWORD` | No | — | Pre-configured sign-in password; if omitted, the first visitor can claim a passcode once via the UI |
| `SESSION_SECRET` | No | Ephemeral random | HMAC-SHA256 signing key for Bearer session tokens |
| `MAX_UPLOAD_MB` | No | `20` | Maximum upload/attachment file size in MB (`1`–`100`) |
| `N8N_ENABLED` | No | `false` | Set to `true` to route extraction/chat/email sync to n8n webhooks instead of Gemini AI |
| `N8N_BASE_URL` | No | — | Base URL for optional n8n instance |
| `N8N_WEBHOOK_SECRET` | No | — | Shared secret sent in webhook headers |
| `N8N_INVOICE_ANALYSIS_WEBHOOK` | No | — | Optional n8n single-invoice webhook URL |
| `N8N_BULK_ANALYSIS_WEBHOOK` | No | — | Optional n8n batch-invoice webhook URL |
| `N8N_CHAT_WEBHOOK` | No | — | Optional n8n chat webhook URL |
| `N8N_SUPPLIER_ANALYSIS_WEBHOOK` | No | — | Optional n8n supplier analysis webhook URL |
| `N8N_EMAIL_FETCH_WEBHOOK` | No | — | Optional n8n email ingestion webhook URL |
| `N8N_REPORT_WEBHOOK` | No | — | Optional n8n report generation webhook URL |

---

## API Reference

### Public Read & Preview Endpoints
| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Runtime diagnostics (backend, Gemini readiness, optional n8n status, upload limit) |
| `GET` | `/api/auth/status` | Returns `{ authenticated, username, setupRequired, configuredUsername }` |
| `POST` | `/api/auth/claim` | One-time initial passcode setup when `WORKSPACE_PASSWORD` is unset |
| `POST` | `/api/auth/login` | Authenticates user and returns a signed 24h Bearer token |
| `GET` | `/api/dashboard` | Multi-currency spend, tax, flagged count, and potential exposure aggregates |
| `GET` | `/api/invoices` | Lists invoices with optional `search`, `source`, and `audit` query filters |
| `GET` | `/api/invoices/:id` | Fetches full invoice details, line items, and audit findings |
| `POST` | `/api/reports/generate` | Generates deterministic Markdown financial and audit reports |

### Protected Endpoints (`Authorization: Bearer <token>` Required)
| Method | Path | Description |
| :--- | :--- | :--- |
| `POST` | `/api/invoices` | Creates a manual invoice record and runs audit arithmetic/duplicate checks |
| `PATCH` | `/api/invoices/:id` | Updates payment status, audit status, findings, or invoice details/line items |
| `DELETE` | `/api/invoices/:id` | Deletes an invoice and clears its binary deduplication hash |
| `POST` | `/api/invoices/upload` | Validates and extracts single invoice photo/PDF via Gemini AI (or n8n if enabled) |
| `POST` | `/api/invoices/bulk-upload` | Batch invoice upload & extraction (up to 25 files) |
| `POST` | `/api/chat` | Multimodal Gemini AI assistant over workspace data + optional photo/PDF attachment |
| `POST` | `/api/suppliers/analyse` | Generates Gemini AI supplier spend concentration and pricing analysis |

---

## Local Development & Scripts

```bash
# 1. Install dependencies
npm install

# 2. Configure environment variables
cp .env.example .env
# Add GEMINI_API_KEY=... to .env

# 3. Start full-stack dev server (Express API + Vite SPA on port 3000)
npm run dev

# 4. Type-check client and server
npm run lint

# 5. Build production client & server bundles
npm run build

# 6. Run production server
npm start
```

---

## Security Design
- **Server-Side Key Isolation**: `GEMINI_API_KEY` and optional webhook secrets are read exclusively on the Express backend and are never exposed in client bundles or UI settings inputs.
- **Credential Hashing & Timing Safety**: Passcodes claimed at runtime are salted and hashed with `scryptSync` (`N=16384`, 64-byte key) and verified via `crypto.timingSafeEqual` over SHA-256 digests.
- **Strict File Validation**: All uploaded invoices and chat attachments undergo binary magic-byte inspection and image dimension bounds checking before reaching `@google/genai`.
- **No Persistent Browser Token Leakage**: Auth tokens stay strictly in memory (`Authorization: Bearer`) and are never written to `localStorage` or `sessionStorage`.
