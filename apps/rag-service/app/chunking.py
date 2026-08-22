import hashlib
import re
from collections.abc import Iterable
from uuid import UUID, uuid5

from .models import (
    ArticleChunkRequest,
    ChunkPreview,
    ChunkPreviewRequest,
    FaqChunkRequest,
    ProductChunkRequest,
)

TARGET_CHARS = 1_200
MAX_CHARS = 1_800
_HEADING = re.compile(r"^(?:#{1,6}\s+.+|\d+(?:\.\d+)*[.)]?\s+.+|[A-Z][A-Z\s/&-]{3,80})$")
_SENTENCE_BOUNDARY = re.compile(r"(?<=[.!?])\s+")


def _clean(value: str) -> str:
    return re.sub(r"[ \t]+", " ", value.replace("\r\n", "\n").replace("\r", "\n")).strip()


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def _make_chunk(
    document_id: UUID,
    index: int,
    kind: str,
    content: str,
    metadata: dict[str, object],
) -> ChunkPreview:
    content = content.strip()
    digest = _digest(content)
    return ChunkPreview(
        id=uuid5(document_id, f"{kind}:{index}:{digest}"),
        index=index,
        kind=kind,
        content=content,
        content_sha256=digest,
        estimated_tokens=max(1, (len(content) + 3) // 4),
        metadata=metadata,
    )


def _split_oversized(value: str, limit: int = MAX_CHARS) -> list[str]:
    if len(value) <= limit:
        return [value]
    pieces: list[str] = []
    current = ""
    for sentence in _SENTENCE_BOUNDARY.split(value):
        if len(sentence) > limit:
            words = sentence.split()
            for word in words:
                candidate = f"{current} {word}".strip()
                if len(candidate) > limit and current:
                    pieces.append(current)
                    current = word
                else:
                    current = candidate
            continue
        candidate = f"{current} {sentence}".strip()
        if len(candidate) > limit and current:
            pieces.append(current)
            current = sentence
        else:
            current = candidate
    if current:
        pieces.append(current)
    return pieces


def _sections(title: str, content: str) -> Iterable[tuple[str, list[str]]]:
    heading = title
    paragraphs: list[str] = []
    for block in re.split(r"\n\s*\n|\n(?=#{1,6}\s)", _clean(content)):
        block = block.strip()
        if not block:
            continue
        lines = [line.strip() for line in block.splitlines() if line.strip()]
        if len(lines) == 1 and _HEADING.match(lines[0]):
            if paragraphs:
                yield heading, paragraphs
                paragraphs = []
            heading = re.sub(r"^#{1,6}\s+", "", lines[0]).strip()
        else:
            paragraphs.extend(_split_oversized("\n".join(lines)))
    if paragraphs:
        yield heading, paragraphs


def _chunk_article(request: ArticleChunkRequest) -> list[ChunkPreview]:
    chunks: list[ChunkPreview] = []
    for heading, paragraphs in _sections(request.title, request.content):
        body = ""
        for paragraph in paragraphs:
            candidate = f"{body}\n\n{paragraph}".strip()
            prefix = f"{heading}\n\n" if heading else ""
            if body and len(prefix) + len(candidate) > TARGET_CHARS:
                chunks.append(_make_chunk(
                    request.document_id,
                    len(chunks),
                    request.kind,
                    f"{prefix}{body}",
                    {"section_heading": heading, "language": request.language},
                ))
                body = paragraph
            else:
                body = candidate
        if body:
            prefix = f"{heading}\n\n" if heading else ""
            chunks.append(_make_chunk(
                request.document_id,
                len(chunks),
                request.kind,
                f"{prefix}{body}",
                {"section_heading": heading, "language": request.language},
            ))
    if not chunks:
        chunks.append(_make_chunk(
            request.document_id,
            0,
            request.kind,
            f"{request.title}\n\n{_clean(request.content)}",
            {"section_heading": request.title, "language": request.language},
        ))
    return chunks


def _chunk_faq(request: FaqChunkRequest) -> list[ChunkPreview]:
    return [
        _make_chunk(
            request.document_id,
            index,
            request.kind,
            f"Question: {_clean(item.question)}\nAnswer: {_clean(item.answer)}",
            {
                "question": _clean(item.question),
                "category": item.category or "",
                "language": request.language,
            },
        )
        for index, item in enumerate(request.items)
    ]


def _product_content(request: ProductChunkRequest, index: int) -> tuple[str, dict[str, object]]:
    item = request.items[index]
    fields = [
        ("Product", item.name),
        ("SKU", item.sku),
        ("Brand", item.brand),
        ("Category", item.category),
        ("Description", item.description),
        ("Price", " ".join(value for value in (item.currency, item.price) if value)),
        ("Availability", item.availability),
        ("Product URL", str(item.product_url) if item.product_url else None),
        ("Image URL", str(item.image_url) if item.image_url else None),
    ]
    content = "\n".join(f"{label}: {_clean(value)}" for label, value in fields if value)
    metadata: dict[str, object] = {
        "name": item.name,
        "sku": item.sku or "",
        "brand": item.brand or "",
        "category": item.category or "",
        "price": item.price or "",
        "currency": item.currency or "",
        "availability": item.availability or "",
        "product_url": str(item.product_url) if item.product_url else "",
        "image_url": str(item.image_url) if item.image_url else "",
        "language": request.language,
    }
    return content, metadata


def _chunk_products(request: ProductChunkRequest) -> list[ChunkPreview]:
    chunks: list[ChunkPreview] = []
    for index in range(len(request.items)):
        content, metadata = _product_content(request, index)
        chunks.append(_make_chunk(request.document_id, index, request.kind, content, metadata))
    return chunks


def preview_chunks(request: ChunkPreviewRequest) -> list[ChunkPreview]:
    if isinstance(request, ArticleChunkRequest):
        return _chunk_article(request)
    if isinstance(request, FaqChunkRequest):
        return _chunk_faq(request)
    return _chunk_products(request)
