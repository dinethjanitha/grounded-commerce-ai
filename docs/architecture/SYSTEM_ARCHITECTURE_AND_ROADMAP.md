# AI Customer Service SaaS Platform
## Master System Architecture, Database Schema, & Phased Technical Roadmap

---

## 1. Executive Summary & Core Architectural Principles

This document provides the complete technical specification for a commercial, multi-tenant AI Customer Service SaaS platform. The platform empowers businesses—specifically **E-Commerce stores**, **Hotels**, **Restaurants**, and **Service Providers**—to deploy low-latency, zero-hallucination AI chatbots across their websites and WhatsApp.

### The Architectural Triad: Accuracy, Speed, & Cost Efficiency

To build a high-margin commercial SaaS product, the architecture enforces three strict design pillars:

```
                  +---------------------------------------------------+
                  |         TRIAD OPTIMIZATION FRAMEWORK              |
                  +---------------------------------------------------+
                  |                                                   |
   ACCURACY       |  * Domain-Aware Chunking (Catalogs, FAQs, Policies) |
  (Zero           |  * Hybrid Search (BM25 Lexical + Dense Vector)    |
   Hallucination) |  * Cross-Encoder Reranking & Strict Grounding     |
                  |                                                   |
   SPEED          |  * Streaming Tokens (SSE/WebSocket, TTFT < 300ms) |
  (Sub-Second)    |  * Redis Semantic Query Cache (< 20ms hit)        |
                  |  * Token Context Pruning (600 tokens vs 4,000)    |
                  |                                                   |
   LOW COST       |  * Tiered LLM Routing (80% Haiku/4o-mini, 20% 4o) |
  (High Profit    |  * Vector Quantization (int8, 4x-8x RAM savings)  |
   Margin)        |  * Exact API Cost & Token Metering per Tenant     |
                  +---------------------------------------------------+
```

---

## 2. Target Client Verticals & Use Case Specs

### Vertical A: E-Commerce Product Support
* **Data Sources**: CSV product catalog feeds (Product Name, Category, Price, SKU, Specs, Stock Availability, Direct Link), Store policies (Refunds, Shipping, Warranties).
* **Core Capabilities**:
  * **Product Recommendation**: Filter products by constraints (e.g., "Waterproof smartwatch under $150").
  * **Spec Comparison**: Side-by-side spec comparison between products.
  * **Order Status (Action Agent)**: Query live order status by Order ID & Email.

### Vertical B: Hotel & Restaurant Inquiries & Bookings
* **Data Sources**: Room rates & amenities, Food & Beverage menus (Price, Ingredients, Allergens/Dietary tags: Vegan, Gluten-Free, Halal), House rules & check-in times.
* **Core Capabilities**:
  * **Menu & Amenity Inquiries**: Instant filter on dietary options, parking, pool hours.
  * **Smart Reservation (Slot-Filling Agent)**: Collects date, time, party size, guest contact info $\rightarrow$ triggers booking confirmation.

---

## 3. High-Level Architecture Topology

```mermaid
flowchart TD
    subgraph Customer_Channels ["Customer Interface Channels"]
        WIDGET["Embeddable JS Widget (25KB Shadow DOM)"]
        WA["WhatsApp Business API (Meta Webhooks)"]
        DASH["Business Admin Dashboard (Next.js)"]
    end

    subgraph Ingress_Layer ["Ingress & Acceleration Layer"]
        GW["API Gateway & Auth Verification"]
        CACHE[("Redis Semantic Query Cache")]
        ROUTER{"Tiered LLM Query Router"}
    end

    subgraph Core_Services ["Core Application Services"]
        TS["Tenant Management Service"]
        KS["Knowledge Ingestion Engine"]
        CS["Chat Engine & RAG Orchestrator"]
        METER["API Cost & Usage Metering Service"]
        INT["Integration & Handover Service"]
    end

    subgraph Data_Engine ["Multi-Tenant Data Engine"]
        PDB[("PostgreSQL (RLS Schema & Metadata)")]
        VDB[("Vector Database (Qdrant Quantized)")]
        OBJ["S3 Compatible Object Storage"]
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
    CS --> PDB
    CS --> METER

    KS --> OBJ
    KS --> VDB
    KS --> PDB
```

---

## 4. Multi-Tenant Database Schema (PostgreSQL)

Data separation is enforced using **PostgreSQL Row-Level Security (RLS)**. Every table includes a `tenant_id` column.

```sql
-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. TENANTS TABLE
CREATE TABLE tenants (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(255) NOT NULL,
    domain VARCHAR(255) UNIQUE NOT NULL,
    vertical VARCHAR(50) NOT NULL DEFAULT 'ecommerce', -- 'ecommerce', 'hospitality', 'services'
    plan_tier VARCHAR(50) DEFAULT 'starter', -- 'starter', 'pro', 'enterprise'
    monthly_message_quota INT DEFAULT 1000,
    custom_branding JSONB DEFAULT '{"primary_color": "#0066FF", "bot_name": "AI Assistant", "welcome_msg": "Hello! How can I help you today?"}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 2. USERS / ADMINS TABLE
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    role VARCHAR(50) DEFAULT 'admin', -- 'admin', 'agent'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_users_tenant ON users(tenant_id);

-- 3. KNOWLEDGE DOCUMENTS TABLE
CREATE TABLE documents (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    source_type VARCHAR(50) NOT NULL, -- 'pdf', 'docx', 'csv', 'faq'
    s3_file_path TEXT,
    file_size_bytes BIGINT,
    status VARCHAR(50) DEFAULT 'processing', -- 'processing', 'indexed', 'failed'
    chunk_count INT DEFAULT 0,
    metadata JSONB DEFAULT '{}',
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_documents_tenant_status ON documents(tenant_id, status);

-- 4. CONVERSATIONS TABLE
CREATE TABLE conversations (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    channel VARCHAR(50) NOT NULL, -- 'widget', 'whatsapp'
    customer_identifier VARCHAR(255) NOT NULL, -- Session UUID or Phone Number
    customer_name VARCHAR(255),
    status VARCHAR(50) DEFAULT 'bot_active', -- 'bot_active', 'human_takeover', 'closed'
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
    citations JSONB DEFAULT '[]',
    confidence_score NUMERIC(3, 2),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_messages_conversation ON messages(conversation_id);

-- 6. API USAGE & COST LOGS TABLE
CREATE TABLE usage_logs (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tenant_id UUID NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    operation_type VARCHAR(50) NOT NULL, -- 'chat_generation', 'embedding_ingestion'
    model_name VARCHAR(100) NOT NULL,    -- 'gpt-4o-mini', 'text-embedding-3-small'
    prompt_tokens INT NOT NULL DEFAULT 0,
    completion_tokens INT NOT NULL DEFAULT 0,
    total_tokens INT NOT NULL DEFAULT 0,
    estimated_cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0.000000,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_usage_logs_tenant_date ON usage_logs(tenant_id, created_at);
```

---

## 5. Enterprise RAG Pipeline & Intelligent Chunking

### 5.1 Domain-Aware Chunking Rules
* **CSV Catalogs / Menus**: Each spreadsheet row is converted into an individual structured knowledge chunk:
  `[Product: Samsung S25 Ultra | Category: Smartphones | Price: $1199 | Stock: In Stock | Specs: 512GB, Black | Warranty: 2 Years]`
* **FAQ Knowledge Bases**: Kept as intact Question-Answer pairs so question vector match pulls the complete answer.
* **PDF / DOCX Policies**: Hierarchical section chunking (250–350 tokens) preserving document title and section headers.

### 5.2 Retrieval & Generation Workflow
1. **Query Normalization**: Clean user typos ("samsng wrranty?") into clean search queries.
2. **Qdrant Vector Search**: Cosine similarity lookup filtered strictly by `payload.tenant_id == active_tenant_id`.
3. **RRF & Reranking**: Top-20 candidate chunks filtered through Cross-Encoder reranker model to select Top-3 context chunks (score $>0.60$).
4. **Prompt Construction & Grounding**:
   ```
   System: You are an AI Customer Support Assistant for {tenant_name}. 
   Answer the customer's question strictly using the provided context below.
   If the answer is not contained within the context, reply: "I don't have exact details on that right now. Let me connect you with our support team."
   Do NOT invent prices, specs, or policies.

   Context Chunks:
   {context_chunks}

   User Question: {user_query}
   ```

---

## 6. API Cost & Usage Tracking Specification

Every API request triggers an asynchronous telemetry write to `usage_logs`.

### Cost Calculation Rates Matrix
| Model | Input Rate (per 1M tokens) | Output Rate (per 1M tokens) |
| :--- | :--- | :--- |
| **`GPT-4o-mini`** | \$0.150 | \$0.600 |
| **`Claude 3.5 Haiku`** | \$0.800 | \$4.000 |
| **`text-embedding-3-small`** | \$0.020 | N/A |

### Metering Features
1. **Client Dashboard Usage Bar**: Visual quota meter (`840 / 1,000 messages used`).
2. **Quota Enforcement**: When `tenant.monthly_message_quota` is reached, system smoothly fallbacks to standard lead capture or prompts tenant to upgrade plan.
3. **Super-Admin Profit Margin Dashboard**:
   $$\text{Client Profit Margin (\%)} = \frac{\text{Subscription Price} - \text{Total API Cost}}{\text{Subscription Price}} \times 100$$

---

## 7. Phased Technical Development Roadmap

```mermaid
gantt
    title AI Customer Service SaaS Phased Roadmap
    dateFormat  YYYY-MM-DD
    section Stage 1: MVP Core
    Multi-Tenant DB and Auth           :s1a, 2026-08-01, 10d
    Ingestion and Smart Chunking       :s1b, after s1a, 14d
    RAG Engine and Cost Metering       :s1c, after s1b, 14d
    Embeddable Widget and Dashboard    :s1d, after s1c, 14d
    WhatsApp Cloud Integration         :s1e, after s1d, 10d
    section Stage 2: Precision and Live Agent
    Hybrid BM25 and Vector Search      :s2a, after s1e, 10d
    Cross-Encoder Reranker             :s2b, after s2a, 10d
    Live Agent Takeover Workspace      :s2c, after s2b, 14d
    Knowledge Gap Detector             :s2d, after s2c, 10d
    section Stage 3: Dynamic Agents
    Hotel and Restaurant Booking Agent :s3a, after s2d, 14d
    E-Commerce Order Tracker Agent     :s3b, after s3a, 14d
    CRM and Webhook Sync               :s3c, after s3b, 10d
    section Stage 4: Enterprise Knowledge Graph
    Neo4j Knowledge Graph Integration  :s4a, after s3c, 21d
    Self-Hosted LLM Option             :s4b, after s4a, 21d
```

### Stage Summary Deliverables

#### 🟢 Stage 1: Core Foundation & MVP Launch
* Multi-tenant PostgreSQL database with RLS & JWT Auth.
* Ingestion engine for PDFs, DOCX, CSV product catalogs/menus, and FAQs.
* Qdrant vector database storage with payload tenant filtering.
* High-accuracy RAG engine using `GPT-4o-mini` / `Claude 3.5 Haiku`.
* Embeddable JavaScript Chat Widget (<25KB Shadow DOM) with custom branding.
* Meta WhatsApp Business Cloud API webhook integration.
* Redis short-term conversation memory + Postgres chat logs.
* Admin Dashboard (Next.js): Knowledge Base manager, bot test sandbox, chat log viewer, widget code generator.
* API Cost & Token Metering Engine with super-admin profit margin dashboard.

#### 🔵 Stage 2: Hybrid Search & Live Agent Handover
* Hybrid Search (BM25 keyword + Dense vector) with Reciprocal Rank Fusion (RRF).
* Cross-Encoder Reranking layer (`Cohere Rerank v3` / `bge-reranker`).
* Redis Semantic Query Cache for <20ms latency and $0 token cost on recurring FAQs.
* Live Agent Takeover Workspace (real-time WebSocket UI for human takeover).
* Knowledge Gap Detector ("Top Unanswered Questions" dashboard view with 1-click KB addition).

#### 🟡 Stage 3: Dynamic Action Agents & Integrations
* Hotel & Restaurant Reservation Agent (Slot-filling agent $\rightarrow$ Google Calendar / Cal.com / OpenTable).
* E-Commerce Order Tracking Agent (Shopify / WooCommerce / Custom API order lookup).
* Lead Generation & CRM Sync (HubSpot / Mailchimp / Webhooks).

#### 🟣 Stage 4: Knowledge Graph & Enterprise Scale
* Knowledge Graph Integration (Neo4j / GraphRAG) for multi-hop entity reasoning.
* Self-Hosted Open-Source LLM option (Llama-3 / DeepSeek) for enterprise privacy compliance.
* Automated RAG Evaluation Pipeline (Ragas / TruLens continuous benchmarking).
