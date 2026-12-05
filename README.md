# AI Customer Service & Conversational Commerce SaaS (`grounded-commerce-ai`)

**An open-source, multi-tenant AI customer support and conversational commerce monorepo built with grounded RAG contracts, bounded LangGraph orchestration, WhatsApp Cloud API workers, and PostgreSQL Row-Level Security (RLS).**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-Python_3.12-009688?logo=fastapi&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16_RLS-4169E1?logo=postgresql&logoColor=white)
![Qdrant](https://img.shields.io/badge/Qdrant-v1.18-DC244C)

[Architecture](#system-architecture) • [Capabilities](#platform-capabilities) • [Preview Gallery](#visual-showcase) • [Workspaces](#monorepo-workspaces) • [Quick Start](#quick-start) • [Verification](#verification--quality-gates) • [Case Study](PORTFOLIO_CASE_STUDY.md)

---

## Why This Exists

Typical AI chatbot demos fall apart in real multi-tenant commerce environments: single-prompt wrappers invent prices or out-of-stock SKUs, controller-only `tenant_id` filters risk cross-tenant leaks, code-mixed queries (*English, Sinhala, Tamil, Singlish, Tanglish*) break brittle keyword routing, and long LLM/webhook calls exhaust database connection pools.

This platform solves those problems with **server-enforced engineering boundaries**:

- **Zero-Trust Multi-Tenancy:** Every tenant request runs inside PostgreSQL RLS (`withTenantContext`) over a dedicated non-superuser DB role (`DATABASE_URL`), isolated Qdrant tenant filters, and separated tenant vs. platform admin JWT/MFA planes.
- **Zero-Hallucination Grounding Contracts:** Model responses are validated deterministically against retrieved catalog/document evidence (`packages/shared/src/types/grounded.ts`); any model-fabricated `product_cards` payload is rejected (`MODEL_PRODUCT_CARDS_REJECTED`), leaving verified card construction to the server.
- **Bounded Agent Execution:** Staged LangGraph orchestration ([ADR 0009](docs/adr/0009-bounded-agent-runtime-rollout.md)) is capped at **3 tool iterations** and **24 graph steps**, with independent shadow evaluation and instant fallback rollback.
- **Short-Transaction Worker Discipline:** Async WhatsApp media processing (`apps/api`) separates Meta Graph API downloads, vision/OCR inference, and vector lookups from short PostgreSQL transactions and atomic order/inventory updates.

---

## System Architecture

### Service Topology

```mermaid
flowchart LR
    Widget["Web Chat Widget\nShadow DOM SDK"] --> API
    WA["Meta WhatsApp\nCloud API"] --> API
    Dash["Next.js 16 Dashboard\n& Platform Console (BFF)"] --> API

    subgraph Core["Node.js / TypeScript Control Plane (apps/api)"]
        API["Express REST + WebSocket Hub"]
        Agent["Intent Router & Bounded\nLangGraph Runtime"]
        Commerce["Commerce, Orders &\nBank-Slip Verification"]
        Workers["Async Workers\nMedia, Outbox, Routing, SLA"]
    end

    subgraph RAG["Python Retrieval Plane (apps/rag-service)"]
        FastAPI["FastAPI Service &\nIngestion Workers"]
    end

    Core --> PG[("PostgreSQL 16\n80 Migrations + RLS")]
    Core --> Redis[("Redis 7\nCache, Dedupe & Rate Limits")]
    Core --> FastAPI
    FastAPI --> Qdrant[("Qdrant\nTenant Vectors")]
    FastAPI --> MinIO[("MinIO / S3\nDocuments & Media")]
```

### Customer Turn & Grounding Lifecycle

```mermaid
sequenceDiagram
    autonumber
    actor Customer as Customer (Web / WhatsApp)
    participant API as Express API & Workers
    participant Router as IntentRouter & Policy
    participant RAG as Python RAG Service + Qdrant
    participant LLM as OpenRouter / Deterministic Gen
    participant DB as PostgreSQL 16 (RLS)

    Customer->>API: Send text, voice note, product photo, or bank slip
    API->>DB: Acquire short tenant transaction (dedupe / persist / load context)
    alt Inbound Media (Audio / Image / Bank Slip)
        API->>LLM: Transcribe audio or run ProductVision / Slip OCR outside DB lock
    end
    API->>Router: Classify intent, dialect & plural/product entities
    Router->>RAG: Hybrid search (tenant-filtered vector + reranking)
    RAG-->>API: Verified catalog/FAQ/document evidence + citations
    API->>LLM: Generate reply constrained to retrieved evidence
    API->>API: ValidateGroundedResponse (reject model product_cards)
    alt Confirmed Order or Human Handoff
        API->>DB: Atomic checkout stock decrement OR Module 5 queue/outbox update
    end
    API-->>Customer: Grounded reply + verified product cards + citations
```

---

## Platform Capabilities

| Area | Implemented Engineering Controls |
| --- | --- |
| **Multi-Tenancy & Auth** | 80 SQL migrations (`0000`–`0078`), PostgreSQL RLS verified at startup (`assertDatabaseRoleIsRlsSafe`), dual DB roles (`DATABASE_URL` vs `MIGRATION_DATABASE_URL`), separate tenant & platform JWT issuers/secrets, TOTP MFA, Google OAuth, and refresh-session `jti` revocation |
| **Grounded RAG Engine** | Python 3.12 FastAPI service with async `catalog`, `faq`, `document`, and `index` workers, conflict flagging on FAQ imports, Qdrant tenant filtering, Voyage embeddings/reranking, and deterministic offline fallback mode |
| **Bounded Agent Runtime** | LangGraph state graph capped at 3 tool iterations & 24 graph steps, `legacy` / `langgraph` / `agent_v2_shadow` / `agent_v2_canary` modes, telemetry without raw prompts/secrets |
| **Multilingual Routing** | Supports **English (`en`)**, **Sinhala (`si`)**, **Singlish (`si-Latn`)**, **Tamil (`ta`)**, and **Tanglish (`ta-Latn`)** with colloquial pronoun resolution and collection-vs-product disambiguation |
| **Conversational Commerce** | Product catalog CRUD synced to `knowledge_jobs`, transactional checkout with atomic inventory decrement, Meta WhatsApp HMAC webhooks (with dual-secret rotation), audio transcription, vision cross-verification, and bank-slip review |
| **Human Operations & Widget** | Queue routing, eligibility/SLA lifecycle worker, WebSocket `RealtimeHub` backed by transactional outbox tables, immutable operational audit triggers, plus a closed Shadow DOM widget (~`30.97 kB` raw / ~`9.29 kB` gzip) |
| **Application Security** | SSRF IP & manual redirect validation (`apps/api/src/security/ssrf-filter.ts`), AES-256-GCM integration & message encryption, Next.js CSP headers, RBAC (`owner`/`admin` vs `agent` vs `platform_admin`), Zod boundary & env validation |

---

## Visual Showcase

UI preview slots are pre-wired to [`docs/assets/`](docs/assets/README.md). Capture demo screenshots using the filenames in [the visual assets guide](docs/assets/README.md) and drop them in `docs/assets/` to render the gallery:

| Tenant Overview (`docs/assets/dashboard-overview.png`) | Live Agent Inbox (`docs/assets/agent-inbox.png`) |
| :---: | :---: |
| ![Tenant Console Overview](docs/assets/dashboard-overview.png) | ![Live Agent Inbox](docs/assets/agent-inbox.png) |
| **Commerce & Bank Slips (`docs/assets/commerce-orders.png`)** | **Shadow DOM Chat Widget (`docs/assets/web-widget.png`)** |
| ![Commerce Orders Workspace](docs/assets/commerce-orders.png) | ![Embeddable Web Chat Widget](docs/assets/web-widget.png) |

---

## Monorepo Workspaces

| Workspace | Stack | Guide |
| --- | --- | --- |
| [`apps/api`](apps/api) | Node.js 20, Express, TypeScript, LangGraph, `ws` | [API README](apps/api/README.md) |
| [`apps/dashboard`](apps/dashboard) | Next.js 16, React 19, Tailwind CSS 4, TanStack Query | [Dashboard README](apps/dashboard/README.md) |
| [`apps/widget`](apps/widget) | TypeScript, Vite, Closed Shadow DOM Custom Element | [Widget README](apps/widget/README.md) |
| [`apps/rag-service`](apps/rag-service) | Python 3.12, FastAPI, Qdrant, `pypdf`, `boto3` | [RAG Service README](apps/rag-service/README.md) |
| [`packages/shared`](packages/shared) | TypeScript, Zod schemas, grounded contracts, `postgres` migrations | [Shared Migrations](packages/shared/src/db/migrations) |

### Architecture & Engineering Docs

- **[Engineering Case Study](PORTFOLIO_CASE_STUDY.md)** — Deep dive into concurrency, RLS isolation, SSRF hardening, and agent safety architecture.
- **[ADR 0009: Bounded Agent Runtime Rollout](docs/adr/0009-bounded-agent-runtime-rollout.md)** — Staged shadow/canary release gates and automatic rollback policy.
- **[System Architecture & Roadmap](docs/architecture/SYSTEM_ARCHITECTURE_AND_ROADMAP.md)** — End-to-end architecture specification and phased roadmap.
- **[Module 5 Security & Lifecycle Matrix](docs/architecture/MODULE5_SECURITY_AND_LIFECYCLE.md)** — Human takeover authorization boundaries and retention cascade matrix.
- **[Development & Testing Guide](docs/planning/DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md)** & **[Task Tracker](docs/planning/TASKS.md)** — Module breakdown and live integration procedures.

---

## Quick Start

### Prerequisites

- **Node.js 20+** and **npm 10+**
- **Docker** and **Docker Compose** (PostgreSQL 16, Qdrant v1.18, Redis 7, MinIO, RAG service)
- **Python 3.12+** *(optional, only needed to run `apps/rag-service` tests natively outside Docker)*

### 1. Clone & Install Dependencies

```bash
git clone https://github.com/dinethjanitha/grounded-commerce-ai.git
cd grounded-commerce-ai
npm install
```

### 2. Configure Environment Files

Copy **both** the root environment template and the dashboard template, then replace example passwords, JWT keys, and encryption secrets:

```bash
cp .env.example .env
cp apps/dashboard/.env.example apps/dashboard/.env.local
```

#### Choose Your AI Mode

| Mode | Required Settings in `.env` | Best For |
| --- | --- | --- |
| **Offline / Deterministic Dev** | Set `EMBEDDING_PROVIDER=deterministic` and `GENERATION_PROVIDER=deterministic` | Running the full stack, ingestion, tests, and local UI without external paid API keys |
| **Full AI Provider Mode** | Keep `EMBEDDING_PROVIDER=voyage`, `GENERATION_PROVIDER=openrouter`, and add `VOYAGE_API_KEY` + `OPENROUTER_API_KEY` | Live embeddings, cross-encoder reranking, LLM generation, vision cross-verification & audio transcription |
| **WhatsApp Cloud API** *(Optional)* | Add `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_API_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | Signed Meta webhook testing and WhatsApp outbound/media flows |

### 3. Start Infrastructure & Apply Migrations

```bash
docker compose up -d
npm run build --workspace=packages/shared
npm run db:migrate
```

- `npm run db:migrate` provisions the non-superuser runtime role (`APP_DB_USER` / `DATABASE_URL`) with `NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS` and applies all `packages/shared/src/db/migrations/*.sql` files.
- **MinIO Bucket Initialization:** When testing document/product media uploads locally for the first time, create the `saas-knowledge-uploads` bucket in the MinIO Console (`http://localhost:9001`, credentials from `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` in `.env`).

### 4. Bootstrap Platform Superadmin *(Optional)*

There is intentionally no public superadmin registration endpoint. Bootstrap the first operator from a trusted terminal and save the printed TOTP MFA secret in an authenticator app:

```bash
PLATFORM_ADMIN_PASSWORD="use-a-strong-secret" npm run platform-admin:bootstrap -- --email=admin@example.com --name="Platform Admin"
```

### 5. Start Development Servers

```bash
npm run dev
```

`npm run dev` builds `@ai-saas/shared` and starts the TypeScript workspaces alongside the Dockerized infrastructure and `rag-service`.

### Service Ports & Embed Snippet

| Service / UI | Local URL | Purpose |
| --- | --- | --- |
| Dashboard (`apps/dashboard`) | `http://localhost:3000` | Tenant Console & Platform Ops UI |
| Control Plane API (`apps/api`) | `http://localhost:4000` | Express REST API & WebSocket Hub (`/health`) |
| RAG Service (`apps/rag-service`) | `http://localhost:8000` | FastAPI retrieval & ingestion service (`/health`) |
| MinIO API / Console | `http://localhost:9000` / `:9001` | S3-compatible object storage for documents & media |
| Qdrant REST / PostgreSQL / Redis | `:6333` / `:5432` / `:6379` | Vector search, RLS primary DB, and cache |

Embed the Shadow DOM chat widget onto any storefront using a widget key created in the dashboard:

```html
<script
  async
  src="https://your-widget-cdn.example.com/widget.js"
  data-widget-key="wpk_your_32_character_widget_key"
></script>
```

---

## Verification & Quality Gates

Every push and pull request runs automated CI across Node workspaces and Python `pytest` ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)).

### Offline & CI Verification

```bash
# Shared build, typecheck & Zod env validation
npm run build --workspace=packages/shared
npm run typecheck --workspace=packages/shared
npm run env:verify

# API typecheck & build
npm run typecheck --workspace=apps/api
npm run build --workspace=apps/api

# Dashboard typegen/typecheck, ESLint, Vitest (32 files / 80 tests) & production build (118 routes)
npm run typecheck --workspace=apps/dashboard
npm run lint --workspace=apps/dashboard
npx --workspace=apps/dashboard vitest run --maxWorkers=1
npm run build --workspace=apps/dashboard

# Embeddable widget (typecheck, 3 Vitest tests, Vite bundle size check)
npm run verify --workspace=apps/widget

# Python RAG service tests (native Python 3.12+ or Docker test image)
pytest apps/rag-service
# or via Docker:
npm run verify:module3.1
```

Offline API contract, multilingual quality, semantic routing, bounded agent runtime, WhatsApp contract, and security verifiers (`LANGSMITH_TRACING=false` when offline):

```bash
node apps/api/scripts/verify-grounded-contract.cjs
node apps/api/scripts/verify-chatbot-quality.cjs
node apps/api/scripts/verify-semantic-routing.cjs
node apps/api/scripts/verify-agent-runtime-foundation.cjs
node apps/api/scripts/verify-agent-security-rollout.cjs
node apps/api/scripts/verify-module5-11.cjs
```

*(See [ci.yml](.github/workflows/ci.yml) for the full list of 23 offline API verification scripts.)*

### Live Infrastructure Verification

With Docker services (`postgres`, `qdrant`, `redis`, `minio`, `rag-service`) running:

```bash
npm run db:verify-rls
npm run db:verify-auth-rls
npm run qdrant:verify
npm run redis:verify
```

---

## Project Status

- **Completed Core & Channels:** Multi-tenant RLS & platform control plane (`Modules 1–2.8`), hybrid RAG ingestion workers (`Module 3`), grounded generation & conversation core (`Modules 4–4.7`), human agent inbox/takeover & realtime hub (`Module 5`), and embeddable Shadow DOM widget (`Module 6`).
- **Implemented Channels & Ops Slices:** WhatsApp Cloud API inbound/outbound/media processing & bank-slip commerce (`Module 7.1–7.6`), platform admin operational slices (`Module 8.1–8.4`), and bounded agent shadow runtime ([ADR 0009](docs/adr/0009-bounded-agent-runtime-rollout.md)).
- **In Progress / Open Roadmap:** End-to-end live Meta WhatsApp credential acceptance, expanded platform billing/analytics, and broader canary rollout gates (see [TASKS.md](docs/planning/TASKS.md)).

---

## Contributing, Security & License

- **Contributing:** See [CONTRIBUTING.md](CONTRIBUTING.md) for development rules, immutable migration guidelines, and PR checklists.
- **Security:** Please report vulnerabilities privately via GitHub Security Advisories or email per [SECURITY.md](SECURITY.md).
- **License:** Released under the **[MIT License](LICENSE)** — Copyright (c) 2026 Dineth Janitha.
