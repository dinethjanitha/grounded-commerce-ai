import os

os.environ.setdefault("ENVIRONMENT", "test")
os.environ.setdefault("RAG_INTERNAL_API_KEY", "test-internal-key-that-is-at-least-32-characters")
os.environ.setdefault("DATABASE_URL", "postgresql://app:password@postgres/test")
os.environ.setdefault("REDIS_URL", "redis://:password@redis:6379")
os.environ.setdefault("QDRANT_URL", "http://qdrant:6333")
os.environ.setdefault("QDRANT_API_KEY", "test-qdrant-key-at-least-16-characters")
