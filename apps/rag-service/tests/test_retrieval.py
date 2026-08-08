from types import SimpleNamespace

from app.models import RetrievalEvidence
from app.embeddings import EmbeddingError
from app.retrieval import Candidate, HybridRetriever


def candidate(revision, chunk, item, *, semantic=None, lexical=None, exact=False):
    return Candidate((revision, chunk), {"knowledge_item_id": item, "revision_id": revision,
        "chunk_id": chunk, "chunk_type": "product", "content": chunk, "title": item},
        semantic_rank=semantic, semantic_score=0.8 if semantic else None,
        lexical_rank=lexical, lexical_score=0.4 if lexical else None, exact_match=exact)


def retriever(per_item=2):
    value = object.__new__(HybridRetriever)
    value.settings = SimpleNamespace(retrieval_max_chunks_per_item=per_item)
    return value


def test_rrf_deduplicates_stable_chunk_identity_and_merges_branch_scores():
    semantic = [candidate("r1", "c1", "i1", semantic=1)]
    lexical = [candidate("r1", "c1", "i1", lexical=2)]
    results = retriever()._fuse(semantic, lexical, 5)
    assert len(results) == 1
    assert results[0].semantic_rank == 1
    assert results[0].lexical_rank == 2


def test_exact_code_boost_wins_and_per_item_limit_prevents_domination():
    semantic = [candidate("r1", "c1", "i1", semantic=1), candidate("r1", "c2", "i1", semantic=2)]
    lexical = [candidate("r2", "sku", "i2", lexical=3, exact=True)]
    results = retriever(per_item=1)._fuse(semantic, lexical, 5)
    assert [row.identity for row in results] == [("r2", "sku"), ("r1", "c1")]
    assert results[0].combined_score > 1


def test_structured_catalog_source_becomes_location_without_breaking_response_contract():
    value = candidate("11111111-1111-4111-8111-111111111111", "sku-1",
        "22222222-2222-4222-8222-222222222222")
    value.payload["source"] = {
        "document_id": "33333333-3333-4333-8333-333333333333",
        "catalog_import_id": "44444444-4444-4444-8444-444444444444",
        "source_identity": "catalog-row-hash",
        "source_row_number": 4,
    }
    response = retriever()._response(value, 1)
    evidence = RetrievalEvidence.model_validate(response)
    assert evidence.source is None
    assert evidence.source_location["source_row_number"] == 4
    assert evidence.source_location["catalog_import_id"] == "44444444-4444-4444-8444-444444444444"


def test_structured_source_uses_safe_display_label_and_preserves_explicit_location():
    value = candidate("11111111-1111-4111-8111-111111111111", "chunk-1",
        "22222222-2222-4222-8222-222222222222")
    value.payload.update({"source": {"filename": "catalog.csv", "source_row_number": 7},
        "source_location": {"row": 7}})
    response = retriever()._response(value, 1)
    assert response["source"] == "catalog.csv"
    assert response["source_location"] == {"filename": "catalog.csv", "source_row_number": 7, "row": 7}


def test_canonical_revision_fields_hydrate_product_links_and_price():
    value = candidate("11111111-1111-4111-8111-111111111111", "sku-1",
        "22222222-2222-4222-8222-222222222222")
    value.payload.update(retriever()._canonical_structured_fields({
        "name": "ViewStand Foldable",
        "sku": "NS-STAND-410",
        "price": "29.99",
        "currency": "USD",
        "availability": "in stock",
        "product_url": "https://shop.example.com/products/viewstand-foldable",
        "image_url": "https://shop.example.com/images/viewstand-foldable.jpg",
    }))

    response = retriever()._response(value, 1)

    assert response["product"]["price"] == "29.99"
    assert response["product"]["product_url"] == "https://shop.example.com/products/viewstand-foldable"
    assert response["product"]["image_url"] == "https://shop.example.com/images/viewstand-foldable.jpg"


def test_serialized_document_hierarchy_and_location_validate_as_native_json():
    value = candidate("11111111-1111-4111-8111-111111111111", "policy-1",
        "22222222-2222-4222-8222-222222222222")
    value.payload.update({
        "chunk_type": "policy",
        "hierarchy_path": '["Northstar Gear Customer Policy Manual", "Product warranties"]',
        "source_location": '{"page": 4, "section": "Product warranties"}',
    })

    response = retriever()._response(value, 1)
    evidence = RetrievalEvidence.model_validate(response)

    assert evidence.hierarchy == ["Northstar Gear Customer Policy Manual", "Product warranties"]
    assert evidence.source_location == {"page": 4, "section": "Product warranties"}


def test_invalid_serialized_document_metadata_falls_back_safely():
    value = candidate("11111111-1111-4111-8111-111111111111", "policy-1",
        "22222222-2222-4222-8222-222222222222")
    value.payload.update({"hierarchy_path": "not-json", "source_location": "not-json"})

    response = retriever()._response(value, 1)

    assert response["hierarchy"] == []
    assert response["source_location"] == {}


def test_lexical_fallback_is_limited_to_temporary_query_embedding_failures():
    assert HybridRetriever._can_use_lexical_fallback(
        EmbeddingError("EMBEDDING_PROVIDER_UNAVAILABLE", "temporary", True))
    assert not HybridRetriever._can_use_lexical_fallback(
        EmbeddingError("EMBEDDING_AUTHENTICATION_FAILED", "configuration", False))
    assert not HybridRetriever._can_use_lexical_fallback(
        EmbeddingError("EMBEDDING_RESPONSE_INVALID", "invalid", False))
