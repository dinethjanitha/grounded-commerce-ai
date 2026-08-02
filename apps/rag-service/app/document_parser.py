from __future__ import annotations

import hashlib
import html
import io
import re
import time
import zipfile
from dataclasses import dataclass, field
from pathlib import PurePosixPath
from typing import Literal
from uuid import UUID, uuid5
from xml.etree import ElementTree as ET

from pypdf import PdfReader
from pypdf.errors import PdfReadError

PARSER_VERSION = "document-parser-v1"
MAX_CHUNK_CHARS = 1_800
TARGET_CHUNK_CHARS = 1_200
MIN_USEFUL_CHARS = 20
_XML_NS = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
_REL_NS = {"r": "http://schemas.openxmlformats.org/package/2006/relationships"}
_SENTENCE = re.compile(r"(?<=[.!?])\s+")
_HEADING_NUMBER = re.compile(r"^(\d+(?:\.\d+)*)[.)]?\s+(.+)$")
_HTML_BLOCK = re.compile(r"^\s*</?[A-Za-z][^>]*>\s*$")


class DocumentParseError(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


@dataclass(slots=True)
class SourceBlock:
    index: int
    block_type: str
    content: str
    heading_level: int | None = None
    page_number: int | None = None
    warnings: list[str] = field(default_factory=list)


@dataclass(slots=True)
class ParsedDocument:
    source_format: Literal["pdf", "docx", "txt", "markdown"]
    title: str
    blocks: list[SourceBlock]
    warnings: list[str] = field(default_factory=list)
    metadata: dict[str, object] = field(default_factory=dict)


@dataclass(slots=True)
class HierarchicalChunk:
    chunk_id: str
    chunk_index: int
    chunk_type: str
    content: str
    content_sha256: str
    page_number: int | None
    block_index: int
    heading_title: str | None
    parent_heading: str | None
    hierarchy_path: list[str]
    source_location: dict[str, object]
    parser_metadata: dict[str, object]
    estimated_tokens: int
    warnings: list[str]
    review_status: str


def _deadline(started: float, timeout_seconds: float) -> None:
    if time.monotonic() - started > timeout_seconds:
        raise DocumentParseError("DOCUMENT_PROCESSING_TIMEOUT", "Document processing exceeded the time limit.")


def _decode_text(data: bytes) -> tuple[str, str]:
    candidates = []
    if data.startswith(b"\xef\xbb\xbf"):
        candidates.append("utf-8-sig")
    elif data.startswith((b"\xff\xfe", b"\xfe\xff")):
        candidates.append("utf-16")
    candidates.extend(["utf-8", "cp1252"])
    for encoding in candidates:
        try:
            return data.decode(encoding), encoding
        except UnicodeDecodeError:
            continue
    raise DocumentParseError("DOCUMENT_ENCODING_UNSUPPORTED", "The text encoding is not supported.")


def _normalize_text(value: str) -> str:
    value = value.replace("\r\n", "\n").replace("\r", "\n").replace("\x00", "")
    return "\n".join(line.rstrip() for line in value.splitlines()).strip()


def _text_blocks(text: str, max_blocks: int, max_block_chars: int) -> list[SourceBlock]:
    blocks: list[SourceBlock] = []
    for value in re.split(r"\n\s*\n", _normalize_text(text)):
        value = value.strip()
        if not value:
            continue
        if len(value) > max_block_chars:
            raise DocumentParseError("DOCUMENT_BLOCK_LIMIT_EXCEEDED", "A document paragraph exceeds the content limit.")
        blocks.append(SourceBlock(len(blocks), "paragraph", value))
        if len(blocks) > max_blocks:
            raise DocumentParseError("DOCUMENT_BLOCK_COUNT_EXCEEDED", "The document has too many content blocks.")
    return blocks


def parse_txt(data: bytes, *, max_blocks: int, max_block_chars: int) -> ParsedDocument:
    text, encoding = _decode_text(data)
    blocks = _text_blocks(text, max_blocks, max_block_chars)
    if not blocks:
        raise DocumentParseError("DOCUMENT_EMPTY", "The text document contains no usable content.")
    return ParsedDocument("txt", "Untitled document", blocks, metadata={"encoding": encoding})


def parse_markdown(data: bytes, *, max_blocks: int, max_block_chars: int) -> ParsedDocument:
    text, encoding = _decode_text(data)
    lines = _normalize_text(text).splitlines()
    blocks: list[SourceBlock] = []
    paragraph: list[str] = []
    fenced: list[str] | None = None
    fence_marker = ""

    def add(block_type: str, content: str, level: int | None = None, warnings: list[str] | None = None) -> None:
        content = content.strip()
        if not content:
            return
        if len(content) > max_block_chars:
            raise DocumentParseError("DOCUMENT_BLOCK_LIMIT_EXCEEDED", "A Markdown block exceeds the content limit.")
        blocks.append(SourceBlock(len(blocks), block_type, content, level, warnings=warnings or []))
        if len(blocks) > max_blocks:
            raise DocumentParseError("DOCUMENT_BLOCK_COUNT_EXCEEDED", "The document has too many content blocks.")

    def flush() -> None:
        nonlocal paragraph
        if paragraph:
            value = "\n".join(paragraph)
            kind = "blockquote" if all(line.lstrip().startswith(">") for line in paragraph) else "list" if all(re.match(r"\s*(?:[-*+] |\d+[.)] )", line) for line in paragraph) else "paragraph"
            add(kind, value)
            paragraph = []

    for line in lines:
        fence = re.match(r"^\s*(```+|~~~+)", line)
        if fenced is not None:
            if fence and fence.group(1).startswith(fence_marker[0]):
                add("code", "\n".join(fenced), warnings=["CODE_BLOCK"])
                fenced = None
                fence_marker = ""
            else:
                fenced.append(line)
            continue
        if fence:
            flush()
            fenced = []
            fence_marker = fence.group(1)
            continue
        heading = re.match(r"^(#{1,6})\s+(.+?)\s*#*\s*$", line)
        if heading:
            flush()
            add("heading", heading.group(2), len(heading.group(1)))
        elif not line.strip():
            flush()
        elif _HTML_BLOCK.match(line):
            flush()
            add("html", html.escape(line.strip()), warnings=["UNSAFE_HTML_ESCAPED"])
        elif re.match(r"^\s*\|.*\|\s*$", line):
            flush()
            add("table", line)
        else:
            paragraph.append(line)
    if fenced is not None:
        add("code", "\n".join(fenced), warnings=["UNCLOSED_CODE_BLOCK"])
    flush()
    if not blocks:
        raise DocumentParseError("DOCUMENT_EMPTY", "The Markdown document contains no usable content.")
    title = next((block.content for block in blocks if block.block_type == "heading"), "Untitled document")
    return ParsedDocument("markdown", title, blocks, metadata={"encoding": encoding})


def _safe_docx_archive(data: bytes, max_entries: int, max_uncompressed_bytes: int) -> zipfile.ZipFile:
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
        entries = archive.infolist()
    except (zipfile.BadZipFile, OSError) as error:
        raise DocumentParseError("DOCX_MALFORMED", "The DOCX archive is malformed.") from error
    if len(entries) > max_entries:
        archive.close()
        raise DocumentParseError("DOCX_ENTRY_LIMIT_EXCEEDED", "The DOCX archive contains too many entries.")
    total = 0
    for entry in entries:
        path = PurePosixPath(entry.filename.replace("\\", "/"))
        if path.is_absolute() or ".." in path.parts:
            archive.close()
            raise DocumentParseError("DOCX_PATH_TRAVERSAL", "The DOCX archive contains an unsafe path.")
        total += entry.file_size
        if total > max_uncompressed_bytes or (entry.compress_size and entry.file_size / entry.compress_size > 200):
            archive.close()
            raise DocumentParseError("DOCX_EXPANSION_LIMIT_EXCEEDED", "The DOCX archive exceeds expansion limits.")
        lowered = entry.filename.lower()
        if lowered.endswith("vbaproject.bin") or lowered.startswith("word/embeddings/"):
            archive.close()
            raise DocumentParseError("DOCX_ACTIVE_CONTENT_UNSUPPORTED", "Macros and embedded objects are not supported.")
    return archive


def parse_docx(data: bytes, *, max_blocks: int, max_block_chars: int, max_entries: int, max_uncompressed_bytes: int) -> ParsedDocument:
    archive = _safe_docx_archive(data, max_entries, max_uncompressed_bytes)
    try:
        if "word/document.xml" not in archive.namelist():
            raise DocumentParseError("DOCX_MALFORMED", "The DOCX document body is missing.")
        for name in archive.namelist():
            if name.endswith(".rels"):
                try:
                    relationships = ET.fromstring(archive.read(name))
                except ET.ParseError as error:
                    raise DocumentParseError("DOCX_MALFORMED", "A DOCX relationship file is malformed.") from error
                if any(node.attrib.get("TargetMode", "").lower() == "external" for node in relationships.findall("r:Relationship", _REL_NS)):
                    raise DocumentParseError("DOCX_EXTERNAL_RELATIONSHIP", "External DOCX relationships are not supported.")
        try:
            root = ET.fromstring(archive.read("word/document.xml"))
        except ET.ParseError as error:
            raise DocumentParseError("DOCX_MALFORMED", "The DOCX document XML is malformed.") from error
    finally:
        archive.close()
    body = root.find("w:body", _XML_NS)
    if body is None:
        raise DocumentParseError("DOCX_MALFORMED", "The DOCX document body is malformed.")
    blocks: list[SourceBlock] = []

    def add(kind: str, content: str, level: int | None = None) -> None:
        content = re.sub(r"[ \t]+", " ", content).strip()
        if not content:
            return
        if len(content) > max_block_chars:
            raise DocumentParseError("DOCUMENT_BLOCK_LIMIT_EXCEEDED", "A DOCX block exceeds the content limit.")
        blocks.append(SourceBlock(len(blocks), kind, content, level))
        if len(blocks) > max_blocks:
            raise DocumentParseError("DOCUMENT_BLOCK_COUNT_EXCEEDED", "The document has too many content blocks.")

    for node in body:
        if node.tag == f"{{{_XML_NS['w']}}}p":
            content = "".join(text.text or "" for text in node.findall(".//w:t", _XML_NS))
            style = node.find("w:pPr/w:pStyle", _XML_NS)
            style_value = style.attrib.get(f"{{{_XML_NS['w']}}}val", "") if style is not None else ""
            heading = re.match(r"Heading\s*([1-6])", style_value, re.IGNORECASE)
            is_list = node.find("w:pPr/w:numPr", _XML_NS) is not None
            add("heading" if heading else "list" if is_list else "paragraph", content, int(heading.group(1)) if heading else None)
        elif node.tag == f"{{{_XML_NS['w']}}}tbl":
            rows = []
            for row in node.findall("w:tr", _XML_NS):
                cells = ["".join(text.text or "" for text in cell.findall(".//w:t", _XML_NS)).strip() for cell in row.findall("w:tc", _XML_NS)]
                rows.append(" | ".join(cells))
            add("table", "\n".join(rows))
    if not blocks:
        raise DocumentParseError("DOCUMENT_EMPTY", "The DOCX document contains no usable content.")
    title = next((block.content for block in blocks if block.block_type == "heading"), "Untitled document")
    return ParsedDocument("docx", title, blocks)


def parse_pdf(data: bytes, *, max_pages: int, max_text_chars: int, timeout_seconds: float) -> ParsedDocument:
    started = time.monotonic()
    try:
        reader = PdfReader(io.BytesIO(data), strict=True)
    except (PdfReadError, ValueError, OSError) as error:
        raise DocumentParseError("PDF_MALFORMED", "The PDF document is malformed.") from error
    if reader.is_encrypted:
        raise DocumentParseError("PDF_ENCRYPTED", "Password-protected PDFs are not supported.")
    if len(reader.pages) > max_pages:
        raise DocumentParseError("PDF_PAGE_LIMIT_EXCEEDED", "The PDF exceeds the page limit.")
    blocks: list[SourceBlock] = []
    warnings: list[str] = []
    extracted_chars = 0
    for page_number, page in enumerate(reader.pages, 1):
        _deadline(started, timeout_seconds)
        if "/Contents" not in page:
            warnings.append(f"EMPTY_PAGE:{page_number}")
            continue
        try:
            text = _normalize_text(page.extract_text(extraction_mode="layout") or "")
        except Exception as error:
            raise DocumentParseError("PDF_EXTRACTION_FAILED", f"Text extraction failed on page {page_number}.") from error
        if not text:
            warnings.append(f"EMPTY_PAGE:{page_number}")
            continue
        extracted_chars += len(text)
        if extracted_chars > max_text_chars:
            raise DocumentParseError("DOCUMENT_TEXT_LIMIT_EXCEEDED", "Extracted PDF text exceeds the content limit.")
        for paragraph in re.split(r"\n\s*\n", text):
            paragraph = paragraph.strip()
            if not paragraph:
                continue
            heading_match = _HEADING_NUMBER.match(paragraph) if "\n" not in paragraph else None
            kind = "heading" if heading_match or (len(paragraph) <= 100 and paragraph.isupper()) else "paragraph"
            blocks.append(SourceBlock(len(blocks), kind, paragraph, len(heading_match.group(1).split(".")) if heading_match else 1 if kind == "heading" else None, page_number))
    if not blocks:
        raise DocumentParseError("PDF_IMAGE_ONLY", "The PDF contains no extractable text and may require OCR.")
    title = next((block.content for block in blocks if block.block_type == "heading"), "Untitled document")
    return ParsedDocument("pdf", title, blocks, warnings, {"page_count": len(reader.pages)})


def parse_document(data: bytes, source_format: str, **limits: object) -> ParsedDocument:
    if not data:
        raise DocumentParseError("DOCUMENT_EMPTY", "The uploaded document is empty.")
    common = {"max_blocks": int(limits.get("max_blocks", 10_000)), "max_block_chars": int(limits.get("max_block_chars", 50_000))}
    if source_format == "txt":
        return parse_txt(data, **common)
    if source_format in {"md", "markdown"}:
        return parse_markdown(data, **common)
    if source_format == "docx":
        return parse_docx(data, **common, max_entries=int(limits.get("max_docx_entries", 2_000)), max_uncompressed_bytes=int(limits.get("max_docx_uncompressed_bytes", 100_000_000)))
    if source_format == "pdf":
        return parse_pdf(data, max_pages=int(limits.get("max_pdf_pages", 500)), max_text_chars=int(limits.get("max_text_chars", 5_000_000)), timeout_seconds=float(limits.get("timeout_seconds", 30)))
    raise DocumentParseError("DOCUMENT_FORMAT_UNSUPPORTED", "The document format is not supported.")


def _split_content(content: str, limit: int = MAX_CHUNK_CHARS) -> list[str]:
    if len(content) <= limit:
        return [content]
    pieces: list[str] = []
    current = ""
    for sentence in _SENTENCE.split(content):
        words = sentence.split() if len(sentence) > limit else [sentence]
        for part in words:
            candidate = f"{current} {part}".strip()
            if current and len(candidate) > limit:
                pieces.append(current)
                current = part
            else:
                current = candidate
    if current:
        pieces.append(current)
    return pieces


def build_hierarchical_chunks(document_id: UUID, parsed: ParsedDocument) -> list[HierarchicalChunk]:
    headings: list[str] = []
    chunks: list[HierarchicalChunk] = []
    for block in parsed.blocks:
        if block.block_type == "heading":
            level = block.heading_level or 1
            headings = headings[: level - 1]
            while len(headings) < level - 1:
                headings.append("Untitled section")
            headings.append(block.content)
            continue
        for piece_index, piece in enumerate(_split_content(block.content)):
            if len(piece.strip()) < MIN_USEFUL_CHARS and block.block_type in {"paragraph", "blockquote"}:
                continue
            path = list(headings)
            heading = path[-1] if path else parsed.title
            parent = path[-2] if len(path) > 1 else None
            digest = hashlib.sha256(piece.encode("utf-8")).hexdigest()
            stable_name = f"{parsed.source_format}:{block.index}:{piece_index}:{block.block_type}:{'/'.join(path)}:{digest}"
            chunks.append(HierarchicalChunk(
                chunk_id=str(uuid5(document_id, stable_name)), chunk_index=len(chunks), chunk_type=block.block_type,
                content=piece, content_sha256=digest, page_number=block.page_number, block_index=block.index,
                heading_title=heading, parent_heading=parent, hierarchy_path=path,
                source_location={"page_number": block.page_number, "block_index": block.index, "piece_index": piece_index},
                parser_metadata={"parser_version": PARSER_VERSION, "source_format": parsed.source_format},
                estimated_tokens=max(1, (len(piece) + 3) // 4), warnings=list(block.warnings),
                review_status="warning" if block.warnings else "valid",
            ))
    if not chunks:
        raise DocumentParseError("DOCUMENT_NO_USEFUL_CONTENT", "The document contains no useful content chunks.")
    return chunks
