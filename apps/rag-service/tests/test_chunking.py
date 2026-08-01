from uuid import UUID

from app.chunking import preview_chunks
from app.models import ArticleChunkRequest, FaqChunkRequest, FaqItem, ProductChunkRequest, ProductItem

DOCUMENT_ID = UUID("11111111-1111-4111-8111-111111111111")


def test_faq_pairs_are_kept_intact_and_deterministic():
    request = FaqChunkRequest(
        kind="faq",
        document_id=DOCUMENT_ID,
        title="Store FAQs",
        items=[
            FaqItem(question="When do you open?", answer="We open at 9 AM."),
            FaqItem(question="Do you deliver?", answer="Yes, within Colombo."),
        ],
    )

    first = preview_chunks(request)
    second = preview_chunks(request)

    assert len(first) == 2
    assert first[0].content == "Question: When do you open?\nAnswer: We open at 9 AM."
    assert first[0].id == second[0].id
    assert first[0].metadata["question"] == "When do you open?"


def test_products_remain_separate_structured_chunks():
    request = ProductChunkRequest(
        kind="product",
        document_id=DOCUMENT_ID,
        title="Catalog",
        items=[
            ProductItem(name="Desk Lamp", sku="L-1", price="49.00", currency="USD", availability="in_stock"),
            ProductItem(name="Floor Lamp", sku="L-2", price="89.00", currency="USD", availability="out_of_stock"),
        ],
    )

    chunks = preview_chunks(request)

    assert len(chunks) == 2
    assert "Product: Desk Lamp" in chunks[0].content
    assert chunks[0].metadata["sku"] == "L-1"
    assert chunks[1].metadata["availability"] == "out_of_stock"


def test_policy_chunks_preserve_section_heading_and_size_boundary():
    long_paragraph = "Returns are accepted within fourteen days. " * 80
    request = ArticleChunkRequest(
        kind="policy",
        document_id=DOCUMENT_ID,
        title="Customer policy",
        content=f"# Returns\n\n{long_paragraph}\n\n# Warranty\n\nWarranty claims require proof of purchase.",
    )

    chunks = preview_chunks(request)

    assert len(chunks) >= 3
    assert all(len(chunk.content) <= 1_900 for chunk in chunks)
    assert chunks[0].metadata["section_heading"] == "Returns"
    assert chunks[-1].metadata["section_heading"] == "Warranty"
