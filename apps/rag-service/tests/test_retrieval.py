from types import SimpleNamespace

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
