# Master Task Tracker & Build Progress
## AI Customer Service & Sales SaaS Platform

This file is the **permanent task tracking document** for the project. Tasks are grouped by Development Module and updated in real-time as development progresses.

---

## 📊 Overall Development Progress

- [x] **Module 1: Monorepo Foundation & Database Infrastructure** (5/5 Tasks Completed - ✅ COMPLETED)
- [x] **Module 2: Authentication, Tenant Registry & Security API** (6/6 Tasks Completed - ✅ COMPLETED)
- [x] **Module 2.5: Tenant Control Plane & Platform Administration** (7/7 Tasks Completed - ✅ COMPLETED)
- [x] **Module 2.6: Account Security, Recovery & User MFA** (6/6 Tasks Completed - ✅ COMPLETED)
- [ ] **Module 3: Knowledge Ingestion & Domain-Aware Smart Chunking** (0/5 Tasks Completed)
- [ ] **Module 4: High-Accuracy RAG Engine, Sales Prompts & Cost Metering** (0/5 Tasks Completed)
- [ ] **Module 5: Embeddable Web Sales Widget (Shadow DOM SDK)** (0/5 Tasks Completed)
- [ ] **Module 6: Meta WhatsApp Business Cloud API Integration** (0/5 Tasks Completed)
- [ ] **Module 7: Live Agent Takeover Workspace & Lead Capture System** (0/5 Tasks Completed)
- [ ] **Module 8: Business Admin Dashboard (Next.js 14+)** (0/6 Tasks Completed)

---

## 📌 Module 1: Monorepo Foundation & Database Infrastructure
*Status*: ✅ **COMPLETED**

- [x] **Task 1.1**: Initialize monorepo directory layout (`apps/api`, `apps/rag-service`, `apps/dashboard`, `apps/widget`, `packages/shared`).
- [x] **Task 1.2**: Create environment variable validation (`env.ts` with Zod) that crashes on boot if secrets are missing.
- [x] **Task 1.3**: Create PostgreSQL DDL migration scripts with Row-Level Security (`RLS`) policies for multi-tenant isolation.
- [x] **Task 1.4**: Write Qdrant vector store connection helper with `int8` scalar quantization & tenant payload indexing.
- [x] **Task 1.5**: Create root `docker-compose.yml` configuring Postgres 16, Redis, and Qdrant.
- [x] *Verification*: `npm run verify:module1` passes environment validation, versioned migrations, forced PostgreSQL RLS, cross-tenant foreign keys, Qdrant tenant filtering, Redis authentication, and TypeScript checks.

---

## 📌 Module 2: Authentication, Tenant Registry & Security API
*Status*: ✅ **COMPLETED**

- [x] **Task 2.1**: Implement `POST /api/v1/auth/register` (Tenant onboarding & admin user creation).
- [x] **Task 2.2**: Implement `POST /api/v1/auth/login` (JWT access & refresh token issuance).
- [x] **Task 2.3**: Implement `POST /api/v1/auth/google` (Google OAuth 2.0 1-click Sign-In).
- [x] **Task 2.4**: Implement `POST /api/v1/auth/api-keys` (Client public API keys & hashed secrets).
- [x] **Task 2.5**: Build Auth Middleware verifying JWTs and injecting `req.tenant_id`.
- [x] **Task 2.6**: Build Sliding-Window Redis Rate Limiter enforcing tenant plan limits (`starter`: 60 req/min, `pro`: 300 req/min).
- [x] *Verification*: `npm run verify:module2` passes registration, password/JWT security, refresh rotation and reuse detection, logout flows, Google authentication controls, RBAC, API-key permissions, tenant-plan rate limits, CORS, and the complete Module 1 regression gate.

---

## 📌 Module 2.5: Tenant Control Plane & Platform Administration
*Status*: ✅ **COMPLETED**

- [x] **Task 2.5.1**: Add tenant lifecycle, plan entitlement, invitation, platform-admin, session, and audit-log schema through immutable migrations `0003_tenant_control_plane.sql` and `0004_platform_session_hardening.sql`.
- [x] **Task 2.5.2**: Enforce live tenant status, user status, role, plan, and authorization-version checks for JWT, refresh-token, and API-key authentication.
- [x] **Task 2.5.3**: Implement tenant profile, settings, entitlement usage, paginated member, and invitation-management APIs.
- [x] **Task 2.5.4**: Implement owner/admin/agent/viewer authorization, final-owner protection, atomic ownership transfer, deactivation, and immediate session revocation.
- [x] **Task 2.5.5**: Implement isolated platform-superadmin authentication with mandatory TOTP MFA, separate JWTs, refresh rotation, logout, and CLI-only bootstrap.
- [x] **Task 2.5.6**: Implement platform tenant search/detail, plan changes, suspension/reactivation, API-key/session blocking, and administrative audit-log access.
- [x] **Task 2.5.7**: Add forced RLS for invitations/audit logs and cumulative live acceptance tests.
- [x] *Verification*: `npm run verify:module2.5` passes Modules 1 and 2 plus tenant CRUD, entitlements, invitations, member controls, ownership transfer, MFA platform administration, suspension/recovery, audit logging, and database-level cross-tenant isolation.

---

## 📌 Module 2.6: Account Security, Recovery & User MFA
*Status*: ✅ **COMPLETED**

- [x] **Task 2.6.1**: Add email verification, password-reset, account-lockout, MFA, auth-event, session metadata, and email-outbox schema through immutable migration `0005_account_security_recovery.sql`.
- [x] **Task 2.6.2**: Implement expiring, hashed, single-use email-verification and password-reset tokens with enumeration-safe request endpoints.
- [x] **Task 2.6.3**: Implement password reset/change with authorization-version increments and complete session revocation.
- [x] **Task 2.6.4**: Implement session listing, remote revocation, five-attempt account lockout, and authentication security-event history.
- [x] **Task 2.6.5**: Implement encrypted tenant-user TOTP secrets, setup/confirmation, MFA login challenges, challenge reuse protection, and secure MFA disable.
- [x] **Task 2.6.6**: Implement a durable RLS-protected email outbox with optional Resend provider delivery and invitation-email queuing.
- [x] *Verification*: `npm run verify:module2.6` passes Modules 1, 2, and 2.5 plus enforced email verification, recovery-token reuse rejection, password/session invalidation, lockout, user MFA, security events, email outbox creation, and RLS isolation.

---

## 📌 Module 3: Knowledge Ingestion & Domain-Aware Smart Chunking
*Status*: ⏸️ **NOT STARTED**

- [ ] **Task 3.1**: Build Python FastAPI microservice structure (`apps/rag-service`).
- [ ] **Task 3.2**: Build CSV Product Catalog Auto-Header Normalizer (Maps varying CSV headers into standard product schema with images, prices, buy links).
- [ ] **Task 3.3**: Build FAQ Parser (Question-Answer paired chunker).
- [ ] **Task 3.4**: Build PDF/DOCX Policy Parser (Hierarchical section chunker).
- [ ] **Task 3.5**: Build Embedding & Vector Upload Pipeline (`text-embedding-3-small` -> Qdrant with `tenant_id` payload).
- [ ] *Verification*: Upload test product catalog CSV and verify structured Qdrant vector indexing filtered by tenant.

---

## 📌 Module 4: High-Accuracy RAG Engine, Sales Prompts & Cost Metering
*Status*: ⏸️ **NOT STARTED**

- [ ] **Task 4.1**: Build Qdrant vector similarity search helper with `tenant_id` payload filter.
- [ ] **Task 4.2**: Integrate Cross-Encoder Reranker (`Cohere Rerank v3` / `bge-reranker`) selecting Top-3 context chunks.
- [ ] **Task 4.3**: Build Grounded Sales Prompt Template (Formats interactive product cards, prices, buy links, and missing info fallback).
- [ ] **Task 4.4**: Build Tiered Model Router (`Claude 3.5 Haiku`/`GPT-4o-mini` for 80% queries, `GPT-4o` for complex reasoning).
- [ ] **Task 4.5**: Build Telemetry & Cost Logger writing token counts and USD costs to `usage_logs` on every request.
- [ ] *Verification*: Execute 10 RAG test queries (in-stock products, out-of-stock items, missing info). Verify 0 hallucinations and accurate cost logs.

---

## 📌 Module 5: Embeddable Web Sales Widget (Shadow DOM SDK)
*Status*: ⏸️ **NOT STARTED**

- [ ] **Task 5.1**: Build encapsulated Web Component Shadow DOM host (`widget.js` < 25KB).
- [ ] **Task 5.2**: Build real-time Server-Sent Events (SSE) / WebSocket token streaming parser.
- [ ] **Task 5.3**: Build UI components: Floating chat bubble, header with logo, dark/light theme, streaming text renderer.
- [ ] **Task 5.4**: Build Product Card UI component (Renders image, title, price, stock tag, and direct "Buy Now" button).
- [ ] **Task 5.5**: Build Lead Capture Form component (Prompts for Name, Email, Phone number).
- [ ] *Verification*: Embed `widget.js` on test HTML page. Verify CSS isolation, mobile drawer, streaming text, and product cards.

---

## 📌 Module 6: Meta WhatsApp Business Cloud API Integration
*Status*: ⏸️ **NOT STARTED**

- [ ] **Task 6.1**: Build WhatsApp Webhook Verification Endpoint (`GET /api/v1/integrations/whatsapp/webhook`).
- [ ] **Task 6.2**: Build Webhook Signature Validator (`X-Hub-Signature-256`).
- [ ] **Task 6.3**: Build Fast Ack & Redis Message Deduplicator (Responds `200 OK` < 500ms; filters `wam_id` in Redis).
- [ ] **Task 6.4**: Build Multi-Tenant Phone Number Router.
- [ ] **Task 6.5**: Build Outbound Message Sender posting RAG replies back to Meta Graph API.
- [ ] *Verification*: Send simulated WhatsApp webhook payload via Postman. Verify fast ack, RAG answer generation, and outbound payload.

---

## 📌 Module 7: Live Agent Takeover Workspace & Lead Capture System
*Status*: ⏸️ **NOT STARTED**

- [ ] **Task 7.1**: Build WebSocket Gateway (`/ws/live-agent`) managing rooms by `tenant_id`.
- [ ] **Task 7.2**: Build Human Takeover Toggle (`bot_active` vs `human_takeover`).
- [ ] **Task 7.3**: Build Inactivity Auto-Handback Timer (Switches back to `bot_active` if human agent is idle for > 5 mins).
- [ ] **Task 7.4**: Build Lead Capture Event Handler (Saves leads and pushes real-time WebSocket alerts to dashboard).
- [ ] **Task 7.5**: Build Live Agent Chat Workspace UI in Next.js.
- [ ] *Verification*: Simulate customer requesting human agent $\rightarrow$ verify WebSocket alert, status switch, and agent takeover.

---

## 📌 Module 8: Business Admin Dashboard (Next.js 14+)
*Status*: ⏸️ **NOT STARTED**

- [ ] **Task 8.1**: Set up Next.js 14 App Router dashboard project with Tailwind CSS & Shadcn UI.
- [ ] **Task 8.2**: Build Knowledge Base Management UI (Upload PDF/CSV, view parsing status, FAQ editor).
- [ ] **Task 8.3**: Build Interactive Bot Simulator Sandbox.
- [ ] **Task 8.4**: Build Leads & Chat History Transcript Viewer.
- [ ] **Task 8.5**: Build Widget Customizer & Script Tag Generator (Change colors, logo, greeting text, copy script tag).
- [ ] **Task 8.6**: Build API Usage & Cost Progress Bar Widget + Super-Admin Profit Margin Dashboard.
- [ ] *Verification*: Perform complete end-to-end admin workflow test (Signup, Upload CSV, Test in Sandbox, Customizer, Usage Check).
