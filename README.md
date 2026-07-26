# AI Customer Service SaaS Platform

A premium, high-accuracy, low-latency, and cost-effective multi-tenant AI Customer Service platform for **E-Commerce**, **Hotels & Restaurants**, and **Service Providers**.

---

## 📚 Master Architecture & Documentation

For the complete technical specification, database schemas, RAG pipeline design, API cost metering, and step-by-step development testing guide, please see:

👉 **[SYSTEM_ARCHITECTURE_AND_ROADMAP.md](SYSTEM_ARCHITECTURE_AND_ROADMAP.md)**  
👉 **[DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md](DEVELOPMENT_PLAN_AND_TESTING_GUIDE.md)**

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
