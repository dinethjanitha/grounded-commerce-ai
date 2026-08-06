from app.embeddings import EmbeddingMetadata
from app.vector_index import (IndexChunk, build_index_chunks, content_set_checksum, deterministic_point_id,
                              point_payload, tenant_filter)


def revision(kind="product", tenant="tenant-a"):
    return {"id": "revision-1", "tenant_id": tenant, "knowledge_item_id": "item-1", "kind": kind,
            "source_type": "upload", "source_document_id": "document-1", "content": "Name: Keyboard",
            "structured_data": {"sku": "SKU-1", "category": "Accessories", "availability": "in_stock"}}


def test_product_payload_is_traceable_and_provider_neutral():
    row = revision()
    chunk = build_index_chunks(row)[0]
    payload = point_payload(row, chunk, EmbeddingMetadata("fake", "model", 8, "Cosine", "1"), 3, "now")
    assert payload["tenant_id"] == "tenant-a"
    assert payload["sku"] == "SKU-1"
    assert payload["embedding_provider"] == "fake"
    assert payload["index_generation"] == 3
    assert "vector" not in payload


def test_document_payload_preserves_hierarchy_and_location():
    row = revision("policy")
    chunks = build_index_chunks(row, [{"deterministic_chunk_id": "same", "chunk_type": "section",
        "content": "Returns within 14 days", "effective_content": "Returns within 14 days", "page_number": 2,
        "block_index": 4, "heading_title": "Returns", "parent_heading": "Policies",
        "hierarchy_path": ["Policies", "Returns"], "source_location": {"page": 2}}])
    assert chunks[0].metadata["hierarchy_path"] == ["Policies", "Returns"]
    assert chunks[0].metadata["page_number"] == 2


def test_document_payload_decodes_database_json_metadata():
    revision = {"kind": "policy", "id": "revision-1"}
    chunks = build_index_chunks(revision, [{
        "deterministic_chunk_id": "chunk-1", "chunk_type": "section", "content": "Warranty details",
        "hierarchy_path": '["Policies", "Warranties"]', "source_location": '{"page": 3}',
    }])
    assert chunks[0].metadata["hierarchy_path"] == ["Policies", "Warranties"]
    assert chunks[0].metadata["source_location"] == {"page": 3}


def test_policy_accepts_plain_text_source_metadata():
    row = revision("policy")
    row["structured_data"] = {"source": "handbook"}
    assert build_index_chunks(row)[0].chunk_id == "revision-1"


def test_vector_identity_is_deterministic_and_tenant_isolated():
    point = deterministic_point_id("tenant-a", "revision", "same")
    assert point == deterministic_point_id("tenant-a", "revision", "same")
    assert point != deterministic_point_id("tenant-b", "revision", "same")


def test_content_checksum_converges_and_tenant_filter_is_mandatory():
    chunks = [IndexChunk("one", "faq", "Question? Answer.", {})]
    assert content_set_checksum(chunks) == content_set_checksum(chunks)
    filter_value = tenant_filter("tenant-a")
    assert filter_value.must[0].key == "tenant_id"
    assert filter_value.must[0].match.value == "tenant-a"
