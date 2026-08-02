import io
import zipfile
from uuid import UUID

import pytest
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from app.document_parser import DocumentParseError, build_hierarchical_chunks, parse_document

DOCUMENT_ID = UUID("22222222-2222-4222-8222-222222222222")
W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def _docx(document_xml: str, extras: dict[str, bytes] | None = None) -> bytes:
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("[Content_Types].xml", "<Types xmlns='http://schemas.openxmlformats.org/package/2006/content-types'/>")
        archive.writestr("word/document.xml", document_xml)
        for name, value in (extras or {}).items():
            archive.writestr(name, value)
    return output.getvalue()


def _pdf(text: str, encrypted: bool = False) -> bytes:
    writer = PdfWriter()
    page = writer.add_blank_page(width=612, height=792)
    stream = DecodedStreamObject()
    stream.set_data(f"BT /F1 12 Tf 72 720 Td ({text}) Tj ET".encode("ascii"))
    page[NameObject("/Contents")] = writer._add_object(stream)
    page[NameObject("/Resources")] = DictionaryObject({
        NameObject("/Font"): DictionaryObject({NameObject("/F1"): DictionaryObject({
            NameObject("/Type"): NameObject("/Font"), NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        })}),
    })
    if encrypted:
        writer.encrypt("secret")
    output = io.BytesIO()
    writer.write(output)
    return output.getvalue()


def _blank_pdf() -> bytes:
    writer = PdfWriter()
    writer.add_blank_page(width=612, height=792)
    output = io.BytesIO()
    writer.write(output)
    return output.getvalue()


def test_pdf_extracts_text_and_preserves_page_number():
    parsed = parse_document(_pdf("Returns are accepted within fourteen days."), "pdf")
    chunks = build_hierarchical_chunks(DOCUMENT_ID, parsed)
    assert chunks[0].page_number == 1
    assert "fourteen days" in chunks[0].content
    assert parsed.metadata["page_count"] == 1


def test_pdf_encrypted_and_empty_are_explicit():
    with pytest.raises(DocumentParseError, match="Password-protected") as encrypted:
        parse_document(_pdf("Hidden", encrypted=True), "pdf")
    assert encrypted.value.code == "PDF_ENCRYPTED"
    with pytest.raises(DocumentParseError) as empty:
        parse_document(_blank_pdf(), "pdf")
    assert empty.value.code == "PDF_IMAGE_ONLY"


def test_docx_preserves_headings_lists_and_tables_in_order():
    xml = f"""<w:document xmlns:w='{W}'><w:body>
      <w:p><w:pPr><w:pStyle w:val='Heading1'/></w:pPr><w:r><w:t>Shipping</w:t></w:r></w:p>
      <w:p><w:r><w:t>Orders leave within two business days.</w:t></w:r></w:p>
      <w:p><w:pPr><w:numPr><w:numId w:val='1'/></w:numPr></w:pPr><w:r><w:t>Track your parcel</w:t></w:r></w:p>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Region</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Days</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    </w:body></w:document>"""
    parsed = parse_document(_docx(xml), "docx")
    assert [block.block_type for block in parsed.blocks] == ["heading", "paragraph", "list", "table"]
    chunks = build_hierarchical_chunks(DOCUMENT_ID, parsed)
    assert chunks[0].hierarchy_path == ["Shipping"]
    assert chunks[-1].content == "Region | Days"


def test_docx_rejects_path_traversal_external_links_and_embedded_objects():
    xml = f"<w:document xmlns:w='{W}'><w:body><w:p><w:r><w:t>Safe paragraph content.</w:t></w:r></w:p></w:body></w:document>"
    with pytest.raises(DocumentParseError) as traversal:
        parse_document(_docx(xml, {"../escape.xml": b"bad"}), "docx")
    assert traversal.value.code == "DOCX_PATH_TRAVERSAL"
    relationships = b"<Relationships xmlns='http://schemas.openxmlformats.org/package/2006/relationships'><Relationship Id='r1' Target='https://example.test' TargetMode='External'/></Relationships>"
    with pytest.raises(DocumentParseError) as external:
        parse_document(_docx(xml, {"word/_rels/document.xml.rels": relationships}), "docx")
    assert external.value.code == "DOCX_EXTERNAL_RELATIONSHIP"
    with pytest.raises(DocumentParseError) as embedded:
        parse_document(_docx(xml, {"word/embeddings/object.bin": b"payload"}), "docx")
    assert embedded.value.code == "DOCX_ACTIVE_CONTENT_UNSUPPORTED"


def test_txt_encodings_and_paragraph_boundaries():
    parsed = parse_document("First paragraph.\r\n\r\nSecond paragraph with caf\u00e9.".encode("utf-16"), "txt")
    assert len(parsed.blocks) == 2
    assert parsed.metadata["encoding"] == "utf-16"


def test_markdown_hierarchy_and_unsafe_content_are_reviewable_data():
    parsed = parse_document(b"# Returns\n\n## Damaged items\n\nContact support for damaged item replacements.\n\n<script>\n\n```js\nconst message = 'embedded code is reviewable only';\n```", "md")
    chunks = build_hierarchical_chunks(DOCUMENT_ID, parsed)
    assert chunks[0].hierarchy_path == ["Returns", "Damaged items"]
    html_block = next(block for block in parsed.blocks if block.block_type == "html")
    assert html_block.content == "&lt;script&gt;"
    assert "UNSAFE_HTML_ESCAPED" in html_block.warnings
    assert any(chunk.chunk_type == "code" for chunk in chunks)


def test_chunk_ids_are_stable_and_limits_are_enforced():
    parsed = parse_document(b"# Policy\n\nReturns are accepted within fourteen days of delivery.", "md")
    first = build_hierarchical_chunks(DOCUMENT_ID, parsed)
    second = build_hierarchical_chunks(DOCUMENT_ID, parsed)
    assert first[0].chunk_id == second[0].chunk_id
    assert first[0].estimated_tokens > 0
    with pytest.raises(DocumentParseError) as limit:
        parse_document(b"one\n\ntwo", "txt", max_blocks=1)
    assert limit.value.code == "DOCUMENT_BLOCK_COUNT_EXCEEDED"
