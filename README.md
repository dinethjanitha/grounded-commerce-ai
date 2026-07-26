# AI Customer Service SaaS Platform

A premium, high-accuracy, low-latency, and cost-effective multi-tenant AI Customer Service platform for **E-Commerce**, **Hotels & Restaurants**, and **Service Providers**.

## Module 1 local setup

Requirements: Node.js 20+, npm, Docker Desktop, and Docker Compose.

1. Copy `.env.example` to `.env` and replace every example password, API key, and JWT secret.
2. Install dependencies with `npm install`.
3. Start infrastructure with `docker compose up -d`.
4. Apply versioned database migrations with `npm run db:migrate`.
5. Run the complete Module 1 acceptance suite with `npm run verify:module1`.

The verification suite checks TypeScript, environment validation, Docker Compose, migration checksums, PostgreSQL RLS read/write isolation, cross-tenant foreign keys, authentication compatibility, Qdrant tenant filtering, and Redis authentication.

The runtime API uses `DATABASE_URL` with a dedicated non-superuser role. `MIGRATION_DATABASE_URL` is administrative and must only be used by migration tooling.

## Authentication and tenant control-plane verification

Run the cumulative production-foundation gate:

```powershell
npm run verify:module2.6
```

This verifies Modules 1, 2, 2.5, and 2.6, including tenant administration, email verification, password recovery, account lockout, session revocation, tenant-user MFA, TOTP-protected platform administration, audit logs, email outbox behavior, and RLS isolation.

Bootstrap the first platform superadmin from a trusted terminal; there is intentionally no public superadmin registration endpoint:

```powershell
$env:PLATFORM_ADMIN_PASSWORD="load-this-from-a-secret-manager"
npm run platform-admin:bootstrap -- --email=admin@example.com --name="Platform Administrator"
```

Store the printed MFA secret securely and add it to an authenticator application. Use separate `PLATFORM_JWT_SECRET` and `PLATFORM_JWT_REFRESH_SECRET` values in production.

For production account email, configure `REQUIRE_EMAIL_VERIFICATION=true`, `RESEND_API_KEY`, `EMAIL_FROM`, and `APP_WEB_URL`. Without `RESEND_API_KEY`, messages remain safely queued in `email_outbox` for a delivery worker instead of being discarded. Configure a separate `MFA_ENCRYPTION_KEY`; the JWT-secret fallback is intended only for local compatibility.

---

## 📚 Master Architecture & Documentation

For the complete technical specification, database schemas, RAG pipeline design, API cost metering, and step-by-step task tracking, please see:

👉 **[SYSTEM_ARCHITECTURE_AND_ROADMAP.md](SYSTEM_ARCHITECTURE_AND_ROADMAP.md)**  
👉 **[DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md](DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md)**  
👉 **[TASKS.md](TASKS.md)**

---

## 🚀 Key Platform Features

* **Multi-Tenant Data Isolation**: PostgreSQL Row-Level Security (RLS) & isolated Qdrant vector spaces.
* **Domain-Aware Smart Chunking**: Specialized ingestion for CSV Product Catalogs, Restaurant Menus, Policy PDFs, and FAQs.
* **Zero Hallucination Grounded RAG**: High-precision retrieval combined with Cross-Encoder reranking and strict fallback guardrails.
* **Embeddable Web Chat Widget**: Lightweight Shadow DOM JS SDK (<25KB) with custom branding, streaming tokens, and mobile responsiveness.
* **WhatsApp Business Integration**: Native webhook integration with Meta WhatsApp Cloud API.
* **API Cost & Usage Metering**: Token counters, cost calculations ($ USD), client monthly message quotas, and platform profit margin analytics.
* **Live Agent Handover**: Seamless takeover queue for human support staff.

---

## 🗺️ Development Roadmap Summary

* **Stage 1 (MVP)**: Core Multi-Tenant Engine, RAG Pipeline, PDF/CSV Ingestion, Web Widget, WhatsApp Integration, Admin Dashboard, and API Cost Metering.
* **Stage 2**: Hybrid BM25 + Vector Search, Reranking, Semantic Redis Cache, Live Agent Inbox, Knowledge Gap Detector.
* **Stage 3**: Hotel/Restaurant Reservation Agent, E-Commerce Order Tracking Agent, CRM Webhooks.
* **Stage 4**: Knowledge Graph (Neo4j), Self-Hosted LLMs, Automated RAG Evaluation Suite.
