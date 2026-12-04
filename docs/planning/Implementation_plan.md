# Enterprise Multi-Tenant AI Customer Service SaaS Platform Architecture & Technical Implementation Plan

## Executive Summary & System Vision

This document presents the complete system architecture, multi-tenant data strategy, enterprise Retrieval-Augmented Generation (RAG) pipeline design, API specification, security model, evaluation framework, and phased roadmap for a commercial AI Customer Service SaaS platform.

### Core Architectural Triad: Accuracy, Speed, & Cost Efficiency

To build a commercially viable SaaS product that delivers **maximum accuracy**, **sub-second speed**, and **ultra-low operating costs**, the platform implements four strategic optimizations:

```
                  +---------------------------------------------------+
                  |         TRIAD OPTIMIZATION FRAMEWORK              |
                  +---------------------------------------------------+
                  |                                                   |
   ACCURACY       |  * HyDE & Query Normalization                     |
  (Precision)     |  * Cross-Encoder Reranking (Cohere/BGE)           |
                  |  * Strict Source Grounding & Fallback Guardrails  |
                  |                                                   |
   SPEED          |  * Streaming Responses (SSE/WebSocket, TTFT <300ms)|
  (Sub-Second)    |  * Parallel Hybrid Search (BM25 + Dense)          |
                  |  * Semantic Vector Caching (Redis, <20ms)         |
                  |                                                   |
   LOW COST       |  * Tiered LLM Routing (Haiku/4o-mini for 80% query)|
  (Max Margin)    |  * Scalar Vector Quantization (4x-8x RAM savings) |
                  |  * Token Context Compression & Pruning            |
                  +---------------------------------------------------+
```

```mermaid
flowchart TD
    subgraph Client_Channels ["Client Channels"]
        WIDGET["Embeddable JS Widget (25KB CDN)"]
        WA["WhatsApp Business API (Meta Webhooks)"]
        DASH["Admin Dashboard (Next.js)"]
    end

    subgraph Ingress_Layer ["API Gateway & Ingress Layer"]
        GW["API Gateway / Auth Router"]
    end

    subgraph Acceleration_Layer ["Cost & Speed Acceleration Layer"]
        CACHE[("Redis Semantic Query Cache")]
        ROUTER{"Tiered LLM Query Router"}
    end

    subgraph Application_Services ["Core Application Services"]
        TS["Tenant Management Service"]
        KS["Knowledge Ingestion Engine"]
        CS["Chat Engine & RAG Orchestrator"]
        AS["Agentic Workflow Service"]
        INT["Integration & Handover Service"]
    end

    subgraph Data_Storage ["Data & Storage Engine"]
        PDB[("PostgreSQL (Metadata & Auth)")]
        VDB[("Vector DB (Qdrant Quantized)")]
        GDB[("Knowledge Graph (Neo4j)")]
        OBJ["S3 Compatible Storage"]
    end

    WIDGET -->|WSS / HTTPS| GW
    WA -->|HTTP Webhook| GW
    DASH -->|HTTPS| GW

    GW --> CACHE
    CACHE -->|Cache Hit| WIDGET
    CACHE -->|Cache Hit| WA
    CACHE -->|Cache Miss| ROUTER

    ROUTER --> CS
    CS --> VDB
    CS --> GDB
    CS --> PDB
    KS --> OBJ
    KS --> VDB
    KS --> GDB
```

---

## 1. High-Level Architecture & Tech Stack Recommendation

### Recommended Production Stack

| Component Layer | Technology Recommendation | Justification |
| :--- | :--- | :--- |
| **Frontend & Dashboard** | **Next.js 14+ (App Router), React, Tailwind CSS, TypeScript** | SSR/SSG performance, modular components, native API routes, fast dashboard rendering. |
| **Chat Widget SDK** | **Vanilla TS / Web Components (Shadow DOM)** | CSS isolation, small footprint (<35KB gzipped), no frame pollution, embeddable via script tag or iframe. |
| **Backend API Microservices**| **Node.js (NestJS / TypeScript) OR Python (FastAPI)** | NestJS for structured modular SaaS backend; Python/FastAPI microservice specifically for RAG Ingestion & Vector NLP pipeline. |
| **Relational Database** | **PostgreSQL 16 with Row-Level Security (RLS)** | Gold standard for multi-tenant SaaS transactional data, role-based security, document indexing. |
| **Vector Database** | **Qdrant (Self-hosted or Cloud) / Pinecone** | Native payload filtering (`tenant_id`), hybrid BM25 + dense vector search, collection partitioning, high QPS. |
| **Knowledge Graph (Phase 3)**| **Neo4j Enterprise / Amazon Neptune** | Native Cypher graph queries, high-performance node-edge relationship traversal for entity reasoning. |
| **Cache & Task Queue** | **Redis + BullMQ / Celery** | Async document ingestion pipelines, conversation session caching, pub/sub for real-time WebSocket events. |
| **Object Storage** | **AWS S3 / Cloudflare R2** | Encrypted store for raw customer uploads (PDFs, DOCX, CSVs, crawled HTML snapshots). |
| **LLM & Reranking Stack** | **OpenAI GPT-4o / Claude 3.5 Sonnet + Cohere Rerank v3 + BGE-M3 / OpenAI text-embedding-3-large** | Hybrid retrieval (dense + sparse), state-of-the-art re-rank precision, sub-second latency. |

---

## 2. Multi-Tenant Architecture & Data Isolation Policy

To guarantee **Zero-Data-Leakage** between client businesses (Tenant A vs Tenant B):

### Isolation Matrix
1. **Relational Data Level**: All Postgres tables contain `tenant_id` (UUIDv4) indexed FK. RLS policies explicitly enforce `WHERE tenant_id = current_setting('app.current_tenant_id')`.
2. **Vector DB Level**:
   - *Option A (Default)*: Shared Collection with Strict Payload Filtering (`tenant_id = X` in every query filter index).
   - *Option B (Enterprise Upgrade)*: Isolated Namespaces / Separate Vector Collections per tenant (`tenant_{uuid}_collection`).
3. **Object Storage Level**: Strict S3 Bucket key prefixing (`s3://tenant-storage/{tenant_id}/{document_id}/...`).
4. **LLM Context Boundary**: Prompt templates enforce system-level boundaries: `Strictly restrict response generation to context bounded by Tenant Token X`. Context chunks are filtered before prompt construction.

```
+---------------------------------------------------------------------------------+
|                                 PLATFORM REGISTRY                               |
+---------------------------------------------------------------------------------+
          |                                                       |
          v                                                       v
+-----------------------------+                         +-----------------------------+
|    TENANT A (UUID: t-101)   |                         |    TENANT B (UUID: t-102)   |
|-----------------------------|                         |-----------------------------|
| - Products Catalog          |                         | - Products Catalog          |
| - FAQ Documents             |                         | - FAQ Documents             |
| - S3: /t-101/docs/          |                         | - S3: /t-102/docs/          |
| - Qdrant Filter: tenant=101 |                         | - Qdrant Filter: tenant=102 |
| - Conversations & Chats     |                         | - Conversations & Chats     |
| - Widget Config & Keys      |                         | - Widget Config & Keys      |
+-----------------------------+                         +-----------------------------+
```

---

## 3. Enterprise RAG System Architecture

```mermaid
flowchart TD
    subgraph Ingestion Pipeline
        DOC[Raw Files: PDF/DOCX/CSV/Web] --> PARSE[Document Parsing & Entity Extraction]
        PARSE --> CHUNK{Intelligent Strategy Router}
        CHUNK -->|Products| P_CHUNK[Structured Catalog Chunker]
        CHUNK -->|FAQs| F_CHUNK[Q&A Pair Chunker]
        CHUNK -->|Policies| H_CHUNK[Hierarchical Section Chunker]
        CHUNK -->|Web| W_CHUNK[DOM Tree Semantic Chunker]
        
        P_CHUNK & F_CHUNK & H_CHUNK & W_CHUNK --> EMBED[Dense Embedding + BM25 Tokenizer]
        EMBED --> VEC_STORE[(Qdrant / Vector Storage with tenant_id payload)]
    end

    subgraph Retrieval & Generation Pipeline
        QUERY[Customer Query] --> REWRITE[Query Understanding & Intent Classifier]
        REWRITE --> HYBRID[Hybrid Retrieval: Dense Vector + BM25 Keyword Search]
        VEC_STORE -->|Tenant Filtered Candidates| HYBRID
        HYBRID --> RERANK[Cross-Encoder Reranker Model - Top 20 -> Top 5]
        RERANK --> GROUND[Context Grounding & Verification]
        GROUND --> PROMPT[Context-Aware Guardrailed Prompt Construction]
        PROMPT --> LLM[LLM Generation: GPT-4o / Claude]
        LLM --> EVAL[Confidence & Hallucination Scoring]
        EVAL -->|High Confidence| RESP[Deliver Answer with Source Citations]
        EVAL -->|Low Confidence / Out of Scope| ESC[Clarify / Human Handover Escalation]
    end
```

### 3.1 Advanced Ingestion & Domain-Aware Intelligent Chunking

| Data Source | Parsing Technique | Chunking Strategy | Extracted Metadata Payload |
| :--- | :--- | :--- | :--- |
| **Product Catalogs (CSV / JSON)** | Row-wise schema mapping + Field normalizer | **Structured Record Chunking**: Each product parsed into an atomic entity block containing attributes (Name, Price, SKU, Spec, Warranty, URL). | `tenant_id`, `doc_id`, `chunk_type: product`, `product_id`, `category`, `price`, `availability_status`, `in_stock`. |
| **FAQ Knowledge Bases** | Pattern matching (`Q:`/`A:`, headers, bullet pairs) | **Question-Answer Pair Chunking**: Question and Answer kept in a single chunk; vector indexing performed on Question + Answer combined, with extra weight on Question vector. | `tenant_id`, `doc_id`, `chunk_type: faq`, `question`, `category`, `last_updated`. |
| **Policy / Legal Docs (PDF/DOCX)** | Structural Markdown AST parser (pdfminer / unstructured) | **Hierarchical Chunking**: Preserves `Document -> Chapter -> Section -> Sub-paragraph` ancestry. Overlapping parent-child windows. | `tenant_id`, `doc_id`, `chunk_type: policy`, `section_title`, `parent_header`, `hierarchy_path`. |
| **Web Crawls / Webpages** | Playwright headless crawler + HTML DOM tree extractor | **Semantic HTML Chunker**: Splits by `<article>`, `<section>`, `<h1>-<h3>` elements while stripping boilerplate nav/footer tags. | `tenant_id`, `doc_id`, `chunk_type: web`, `canonical_url`, `page_title`, `heading_path`. |

### 3.2 Hybrid Retrieval & Reranking Architecture
1. **Dense Vector Search**: Compute embedding for user query (e.g. via `text-embedding-3-large` or `bge-m3`). Perform cosine similarity against tenant vector space.
2. **Sparse Keyword Search**: Compute BM25 lexical score against tenant text indexes for exact matches (part numbers, brand names, promo codes).
3. **Hybrid Rank Fusion (RRF)**: Combine scores using Reciprocal Rank Fusion:
   $$RRF\_Score(d) = \frac{1}{60 + r_{vector}(d)} + \frac{1}{60 + r_{BM25}(d)}$$
4. **Cross-Encoder Reranking**: Retrieve Top 20-30 candidate documents via RRF. Pass query + doc pairs to a Cross-Encoder Reranker model (e.g. `Cohere Rerank v3` or `bge-reranker-large`). Select Top 3-5 candidates with score $> 0.65$.

### 3.3 Knowledge Graph (KG) & Ontology Integration (Phased Target)
- **Graph Schema**: Nodes: `Product`, `Category`, `Brand`, `Feature`, `Policy`, `Location`. Edges: `HAS_BRAND`, `COMPATIBLE_WITH`, `INCLUDES_WARRANTY`, `BELONGS_TO_CATEGORY`.
- **Hybrid Graph-RAG**: When a customer queries "Is the Samsung S25 Ultra compatible with 45W super fast charging?", vector search retrieves product text, while Graph RAG navigates `(Samsung S25 Ultra)-[HAS_SPEC]->(Charging: 45W)` to guarantee 100% deterministic accuracy.

### 3.4 Response Generation, Hallucination Prevention & Human Handover
- **Source Grounding**: Prompts enforce that every statement must cite a specific `[Source: Doc_X, Chunk_Y]`.
- **Confidence Scoring**: If maximum rerank score $< 0.50$ or LLM logprobs signal low certainty, response engine triggers:
  - Option 1: Direct clarification query to customer.
  - Option 2: Dynamic fallback: "I'd like to connect you with a team member who can help answer this precisely."
- **Human Handover Trigger**: Publishes event to WebSocket queue `handover_requested`, switching session state to `HUMAN_TAKEOVER` in Live Agent dashboard.

### 3.5 Triad Optimizations: High Accuracy + Sub-Second Latency + Ultra-Low Cost

1. **Semantic Query Caching (Redis Vector Cache)**:
   - Store incoming user query embeddings and verified bot answers in Redis for 24-72 hours.
   - For incoming queries, check similarity against cache ($>0.96$ threshold).
   - **Impact**: **$0 API cost** and **<20ms response time** for ~30-40% of standard customer questions (e.g., "What are your opening hours?", "Where are you located?").

2. **Tiered Model Routing (Cost Optimization)**:
   - **Tier 1 (Fast & Ultra-Low Cost)**: `Claude 3.5 Haiku` or `GPT-4o-mini` handles ~80% of single-turn FAQ and simple product lookups ($0.0001 per message).
   - **Tier 2 (High Reasoning)**: `GPT-4o` or `Claude 3.5 Sonnet` invoked only for complex multi-product comparisons, policy interpretations, or agentic tool calling.
   - **Impact**: Reduces total LLM API token spend by **70-80%** compared to sending all queries to frontier models.

3. **Scalar Vector Quantization (Infrastructure Cost)**:
   - Enable `int8` Scalar Quantization in Qdrant vector database.
   - **Impact**: Reduces RAM footprint by **4x to 8x** with $<0.5\%$ loss in retrieval accuracy, allowing a single 4GB/8GB RAM server to hold millions of tenant vectors.

4. **Token Context Pruning (Speed & Accuracy)**:
   - Extract only the exact relevant sentences from retrieved chunks rather than injecting full 1000-token documents into the LLM prompt.
   - **Impact**: Reduces prompt token size from ~4,000 tokens to ~600 tokens, boosting generation speed by **3x** and eliminating context distraction.

---

## 4. Database Schema Design (PostgreSQL)

```sql
-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. TENANTS TABLE
CREATE TABLE tenants (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    domain VARCHAR(255) UNIQUE NOT NULL,
    plan_tier VARCHAR(50) DEFAULT 'pro', -- 'starter', 'pro', 'enterprise'
    custom_branding JSONB DEFAULT '{"primary_color": "#0066FF", "bot_name": "AI Assistant"}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 2. USERS / AGENTS TABLE
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    role VARCHAR(50) DEFAULT 'agent', -- 'admin', 'supervisor', 'agent'
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_users_tenant ON users(tenant_id);

-- 3. KNOWLEDGE DOCUMENTS TABLE
CREATE TABLE documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    source_type VARCHAR(50) NOT NULL, -- 'pdf', 'docx', 'csv', 'web', 'faq'
    source_url TEXT,
    s3_file_path TEXT,
    file_size_bytes BIGINT,
    checksum VARCHAR(64),
    status VARCHAR(50) DEFAULT 'processing', -- 'queued', 'processing', 'indexed', 'failed'
    version INT DEFAULT 1,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_documents_tenant_status ON documents(tenant_id, status);

-- 4. CONVERSATIONS TABLE
CREATE TABLE conversations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    channel VARCHAR(50) NOT NULL, -- 'widget', 'whatsapp', 'instagram'
    external_user_id VARCHAR(255) NOT NULL, -- Session ID or Phone Number
    customer_name VARCHAR(255),
    status VARCHAR(50) DEFAULT 'bot_active', -- 'bot_active', 'human_handover', 'resolved'
    assigned_agent_id UUID REFERENCES users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_conversations_tenant ON conversations(tenant_id, status);

-- 5. MESSAGES TABLE
CREATE TABLE messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    sender_type VARCHAR(50) NOT NULL, -- 'customer', 'bot', 'human_agent'
    content TEXT NOT NULL,
    citations JSONB DEFAULT '[]', -- Array of chunk_ids and source doc metadata
    confidence_score NUMERIC(3, 2),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_messages_conversation ON messages(conversation_id);

-- 6. API KEYS TABLE
CREATE TABLE api_keys (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    key_hash VARCHAR(255) UNIQUE NOT NULL,
    key_prefix VARCHAR(10) NOT NULL,
    name VARCHAR(100) NOT NULL,
    permissions JSONB DEFAULT '["read", "write"]',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
```

---

## 5. API Specification & Integration Contracts

### 5.1 Public Widget & WhatsApp Webhook API
```yaml
POST /api/v1/chat/message
Headers:
  X-Tenant-Key: "tenant_pub_key_12345"
  Content-Type: "application/json"
Request Body:
  conversation_id: "conv_uuid_or_null"
  channel: "widget" # or "whatsapp"
  customer_id: "cust_phone_or_session_id"
  message: "Do you have the Samsung S25 Ultra in stock, and what is the warranty?"
Response Body:
  conversation_id: "conv_uuid_67890"
  message_id: "msg_uuid_11111"
  sender: "bot"
  response: "Yes, we have the Samsung S25 Ultra in stock in Black (512GB). It comes with a 2-Year Manufacturer Warranty. [Source: Product Catalog - Samsung S25 Ultra]"
  citations:
    - doc_id: "doc_99"
      title: "Electronics Catalog 2026"
      chunk_id: "chk_456"
      score: 0.94
  confidence_score: 0.96
  handover_recommended: false
```

### 5.2 Knowledge Base Ingestion API
```yaml
POST /api/v1/knowledge/ingest
Headers:
  Authorization: "Bearer <tenant_admin_jwt>"
Content-Type: "multipart/form-data"
Form Data:
  file: <binary_data>
  source_type: "pdf" # 'pdf' | 'csv' | 'docx'
  chunk_strategy: "hierarchical" # 'auto' | 'product_catalog' | 'faq' | 'hierarchical'
Response Body:
  document_id: "doc_uuid_999"
  status: "queued"
  message: "Document queued for async parsing and vector indexing."
```

### 5.3 WhatsApp Webhook Handler (`/api/v1/integrations/whatsapp/webhook`)
- Receives inbound Meta Graph API webhook event payload.
- Validates signature (`X-Hub-Signature-256`).
- Identifies matching `tenant_id` from phone number ID mapping.
- Dispatches query to RAG Engine.
- Posts reply back to WhatsApp Graph API (`/messages`).

---

## 6. Channel Integrations & Embeddable SDK Architecture

### 6.1 Embeddable JavaScript Chat Widget
- Delivered via CDN snippet:
  ```html
  <script src="https://cdn.saas-platform.com/v1/widget.js" 
          data-tenant-key="tpk_live_987654321" 
          async></script>
  ```
- **Architecture**:
  - Encapsulated within Shadow DOM (`attachShadow({mode: 'closed'})`) to avoid styles leaking into target client websites.
  - Supports dynamic custom branding (color scheme, logo, welcome text) fetched on initialization.
  - Maintains session persistence via `localStorage` / `sessionStorage`.
  - Supports fallback to full `iframe` embedding when strict Content Security Policies (CSP) prevent script execution.

### 6.2 WhatsApp Business API Integration Architecture
- Uses official Meta WhatsApp Business Platform (Cloud API).
- Multi-tenant phone routing: Maps each tenant's `WABA_ID` and Phone Number ID to their isolated `tenant_id`.
- Automated Handover Protocol: When `status = human_handover`, bot suppresses automatic AI replies and forwards inbound WhatsApp messages directly to the Live Agent Web Dashboard in real time via WebSockets.

---

## 7. Security, Data Privacy & Offboarding Deletion Workflow

1. **Authentication & Authorization**: JWT token auth for web dashboard; HMAC SHA-256 signatures for API key validation; Webhook secret verification for Meta/WhatsApp.
2. **KMS Encryption**: All database columns containing PII (customer phone numbers, names) encrypted using AES-256 GCM envelope keys. Storage buckets encrypted with customer KMS keys.
3. **Data Deletion Workflow (Tenant Offboarding)**:
   When a tenant cancels or requests account deletion (`DELETE /api/v1/tenant/purge`):
   ```mermaid
   sequenceDiagram
       participant Admin as Tenant Admin
       participant API as Tenant Microservice
       participant DB as Postgres RLS DB
       participant S3 as Object Storage
       participant VDB as Vector Database
       participant KG as Neo4j Graph DB

       Admin->>API: Request Permanent Purge (JWT + Deletion Secret)
       API->>DB: Soft-Delete Tenant Record & Set Status='purging'
       API->>S3: Delete all objects under s3://storage/{tenant_id}/
       API->>VDB: Execute Delete Filter {tenant_id: eq(tenant_id)} or Drop Collection
       API->>KG: Execute Cypher: MATCH (n {tenant_id: $id}) DETACH DELETE n
       API->>DB: Hard Delete all rows WHERE tenant_id = {tenant_id}
       API-->>Admin: Confirmation Purge Audit Receipt Returned
   ```

---

## 8. Agentic AI Future Expansion (Architecture Blueprint)

```mermaid
graph LR
    USER[User Query] --> ROUTER[Agentic Supervisor Router]
    ROUTER -->|Product Search & Compare| SALES[Sales & Recommendation Agent]
    ROUTER -->|Check Order Status| ORDER[Order Tracking Agent]
    ROUTER -->|Schedule Service / Room| BOOKING[Booking & Reservation Agent]
    ROUTER -->|General Policy / FAQ| SUPPORT[RAG Support Agent]

    SALES -->|Tool Call| CAT_TOOL[Product DB API]
    ORDER -->|Tool Call| OMS_TOOL[Shopify / WooCommerce API]
    BOOKING -->|Tool Call| CAL_TOOL[Cal.com / Google Calendar API]
```

### Supported Agent Workflows (Phase 4):
- **Tool / Function Calling Protocol**: Standardized JSON Schema definition for tool parameters.
- **Autonomous Multi-step Execution**: Agent queries internal knowledge, calls external CRM/E-Commerce APIs (e.g. Shopify, Hubspot, Custom Webhooks), aggregates results, and presents actionable options to user.

---

## 9. RAG Quality Evaluation Framework

To maintain enterprise SLA accuracy and prevent hallucination drift, every release undergoes evaluation against a standardized benchmark suite:

### Metric Standards (RAG Triad)
1. **Context Relevance**: Proportion of retrieved chunks that are directly relevant to the user query ($> 0.85$ target).
2. **Groundedness / Faithfulness**: Percentage of claims in the generated response that can be verified directly against retrieved source chunks ($> 0.98$ target).
3. **Answer Relevance**: Measure of how directly the generated answer addresses the question ($> 0.90$ target).

### Continuous Evaluation Pipeline
- **Dataset**: Synthetic & curated test suites containing (Question, Ground Truth Answer, Expected Chunks).
- **Automated Runner**: Evaluated automatically on PR builds using `Ragas` / `TruLens` frameworks before code deployment.

---

## 10. Phased Development Roadmap

```mermaid
gantt
    title AI Customer Service SaaS Phased Roadmap
    dateFormat  YYYY-MM-DD
    section Phase 1: Core RAG
    Multi-Tenant DB & Auth         :p1a, 2026-08-01, 14d
    Ingestion & Chunking Pipeline  :p1b, after p1a, 21d
    Vector Search & RAG Engine     :p1c, after p1b, 21d
    section Phase 2: Channels
    JS Widget & Shadow DOM SDK     :p2a, after p1c, 14d
    WhatsApp Business Cloud Integration :p2b, after p2a, 21d
    Live Agent Handover & Dashboard :p2c, after p2b, 14d
    section Phase 3: Advanced RAG
    Hybrid Search & BM25 Fusion    :p3a, after p2c, 14d
    Cross-Encoder Reranking Layer  :p3b, after p3a, 14d
    Knowledge Graph Proof of Concept :p3c, after p3b, 21d
    section Phase 4: Agentic AI
    Tool-Calling Agent Infrastructure :p4a, after p3c, 21d
    Shopify/CRM E-Commerce Workflows :p4b, after p4a, 21d
```

### Deliverables Summary by Phase
- **Phase 1 (Core Foundation)**: Multi-tenant database, file ingestion (PDF, CSV, DOCX), smart chunkers, vector store setup, standard RAG query API.
- **Phase 2 (Customer Channels)**: Embeddable web chat widget, WhatsApp Business webhook integration, live agent dashboard, human handover queue.
- **Phase 3 (Enterprise Optimization)**: Hybrid search (Vector + BM25), Cross-encoder reranking, Knowledge Graph integration, continuous automated evaluation suite.
- **Phase 4 (Agentic Platform)**: Autonomous tool execution, e-commerce integrations (Shopify, WooCommerce, Stripe), custom API webhooks for automated bookings & order tracking.

---

## Verification & Architecture Sign-Off Plan

To verify this implementation plan as code development begins:
1. **Schema Verification**: Validate PostgreSQL DDL syntax and RLS policies using automated migration tools (`Prisma` / `Drizzle` / `Flyway`).
2. **Ingestion & Retrieval Test Suite**: Run test suite validating parser output on sample CSV catalogs and PDFs across tenant boundaries.
3. **Widget Performance Benchmark**: Benchmark JS bundle size and Shadow DOM rendering across desktop and mobile devices.
4. **End-to-End Handover Test**: Simulate WebSocket triggers from automated bot response to live agent takeover.
