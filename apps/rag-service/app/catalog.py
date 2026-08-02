import csv
import hashlib
import io
import re
from collections import Counter
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Any
from urllib.parse import urlparse


MAX_SAMPLE_ROWS = 100
FIELDS = ("name", "sku", "brand", "price", "sale_price", "currency", "stock_quantity", "availability", "description", "category", "image_url", "product_url")
ALIASES = {
    "name": ("title", "product", "product name", "item name", "name"),
    "sku": ("sku", "item code", "product code", "code"),
    "brand": ("brand", "manufacturer", "maker"),
    "price": ("price", "cost", "regular price", "list price", "unit price"),
    "sale_price": ("sale price", "discount price", "promotional price", "promo price"),
    "currency": ("currency", "currency code"),
    "stock_quantity": ("stock", "inventory", "quantity", "qty", "stock quantity"),
    "availability": ("availability", "status"),
    "description": ("description", "details"),
    "category": ("category", "type"),
    "image_url": ("image", "image url", "photo", "photo url"),
    "product_url": ("url", "product url", "buy link", "link"),
}
FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


class CatalogError(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


@dataclass
class CatalogParseResult:
    encoding: str
    delimiter: str
    quote_character: str | None
    newline_style: str
    headers: list[str]
    column_mapping: dict[str, str]
    mapping_confidence: dict[str, float]
    unmapped_columns: list[str]
    ambiguous_columns: list[dict[str, Any]]
    rows: list[dict[str, Any]]
    warnings: list[dict[str, Any]]

    @property
    def counts(self) -> dict[str, int]:
        statuses = Counter(row["validation_status"] for row in self.rows)
        return {"valid": statuses["valid"], "warning": statuses["warning"], "rejected": statuses["rejected"]}


def normalize_header(value: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9]+", " ", value.strip().lower())).strip()


def safe_cell(value: str) -> str:
    if value.lstrip().startswith(FORMULA_PREFIXES):
        return "'" + value
    return value


def decode_csv(data: bytes) -> tuple[str, str]:
    if not data:
        raise CatalogError("CSV_EMPTY", "The CSV file is empty.")
    if data.startswith(b"\xef\xbb\xbf"):
        return data.decode("utf-8-sig"), "utf-8-sig"
    if data.startswith(b"\xff\xfe"):
        return data.decode("utf-16"), "utf-16-le"
    if data.startswith(b"\xfe\xff"):
        return data.decode("utf-16"), "utf-16-be"
    if b"\x00" in data:
        raise CatalogError("CSV_ENCODING_UNSUPPORTED", "UTF-16 CSV files must include a byte-order mark.")
    try:
        return data.decode("utf-8"), "utf-8"
    except UnicodeDecodeError:
        text = data.decode("cp1252")
        control_count = sum(ord(char) < 32 and char not in "\r\n\t" for char in text)
        if control_count:
            raise CatalogError("CSV_ENCODING_MALFORMED", "The CSV contains malformed or unsupported text encoding.")
        return text, "windows-1252"


def newline_style(text: str) -> str:
    crlf = text.count("\r\n")
    lf = text.count("\n") - crlf
    cr = text.count("\r") - crlf
    styles = [("crlf", crlf), ("lf", lf), ("cr", cr)]
    active = [name for name, count in styles if count]
    if len(active) > 1:
        return "mixed"
    return active[0] if active else "none"


def detect_dialect(text: str) -> csv.Dialect:
    sample = text[:65536]
    try:
        dialect = csv.Sniffer().sniff(sample, delimiters=",;\t|")
    except csv.Error as error:
        raise CatalogError("CSV_DIALECT_AMBIGUOUS", "The CSV delimiter or quoting style could not be determined.") from error
    lines = [line for line in sample.splitlines() if line.strip()][:20]
    if lines and sum(line.count(dialect.delimiter) for line in lines) == 0:
        raise CatalogError("CSV_DIALECT_AMBIGUOUS", "The file does not contain a supported delimiter.")
    return dialect


def _is_url(value: str) -> bool:
    parsed = urlparse(value.strip())
    return parsed.scheme in ("http", "https") and bool(parsed.netloc)


def _score(header: str, field: str, values: list[str]) -> float:
    normalized = normalize_header(header)
    aliases = ALIASES[field]
    if normalized in aliases:
        base = 0.88 if normalized != field.replace("_", " ") else 0.94
    else:
        header_tokens = set(normalized.split())
        overlap = max((len(header_tokens & set(alias.split())) / max(len(header_tokens | set(alias.split())), 1) for alias in aliases), default=0)
        base = overlap * 0.55
    present = [value.strip() for value in values if value.strip()]
    if not present:
        return round(base, 3)
    sample = present[:MAX_SAMPLE_ROWS]
    ratio = lambda predicate: sum(bool(predicate(value)) for value in sample) / len(sample)
    unique_ratio = len(set(sample)) / len(sample)
    if field in ("image_url", "product_url"):
        url_ratio = ratio(_is_url)
        image_ratio = ratio(lambda value: bool(re.search(r"\.(?:png|jpe?g|webp|gif)(?:\?|$)", value, re.I)))
        base += 0.42 * url_ratio + (0.18 * image_ratio if field == "image_url" else 0)
    elif field == "currency":
        base += 0.38 * ratio(lambda value: bool(re.fullmatch(r"[A-Za-z]{3}", value)))
    elif field in ("price", "sale_price"):
        base += 0.32 * ratio(lambda value: bool(re.fullmatch(r"\s*[$EURGBPUSD]*\s*-?\d[\d,]*(?:\.\d+)?\s*", value, re.I)))
    elif field == "stock_quantity":
        base += 0.34 * ratio(lambda value: bool(re.fullmatch(r"\d+", value)))
    elif field == "sku":
        base += 0.18 * unique_ratio + 0.12 * ratio(lambda value: bool(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._/-]*", value)))
    elif field == "availability":
        base += 0.3 * ratio(lambda value: normalize_header(value) in {"in stock", "out of stock", "available", "unavailable", "active", "inactive", "yes", "no"})
    elif field == "name":
        base += 0.15 * unique_ratio + 0.1 * ratio(lambda value: 1 <= len(value) <= 500)
    return round(min(base, 1.0), 3)


def detect_mapping(headers: list[str], source_rows: list[dict[str, str]]) -> tuple[dict[str, str], dict[str, float], list[str], list[dict[str, Any]]]:
    candidates: list[tuple[float, str, str]] = []
    ambiguous: list[dict[str, Any]] = []
    for header in headers:
        values = [row.get(header, "") for row in source_rows[:MAX_SAMPLE_ROWS]]
        scored = sorted(((_score(header, field, values), field) for field in FIELDS), reverse=True)
        best, second = scored[0], scored[1]
        if best[0] >= 0.5:
            candidates.append((best[0], header, best[1]))
        if best[0] >= 0.45 and best[0] - second[0] < 0.12:
            ambiguous.append({"column": header, "candidates": [{"field": best[1], "confidence": best[0]}, {"field": second[1], "confidence": second[0]}]})
    mapping: dict[str, str] = {}
    confidence: dict[str, float] = {}
    used_fields: set[str] = set()
    for score, header, field in sorted(candidates, reverse=True):
        if field not in used_fields and header not in {item["column"] for item in ambiguous}:
            mapping[header] = field
            confidence[header] = score
            used_fields.add(field)
    return mapping, confidence, [header for header in headers if header not in mapping], ambiguous


def _validate_row(source: dict[str, str], mapping: dict[str, str], corrections: dict[str, str] | None = None) -> tuple[dict[str, Any], list[dict[str, str]], list[dict[str, str]]]:
    normalized: dict[str, Any] = {field: source.get(header, "").strip() for header, field in mapping.items()}
    attributes = {header: value.strip() for header, value in source.items() if header not in mapping and value.strip()}
    if attributes:
        normalized["attributes"] = attributes
    normalized.update(corrections or {})
    errors: list[dict[str, str]] = []
    warnings: list[dict[str, str]] = []
    name = str(normalized.get("name", "")).strip()
    if not name:
        errors.append({"field": "name", "code": "NAME_REQUIRED", "message": "A product name is required."})
    elif len(name) > 500:
        errors.append({"field": "name", "code": "NAME_TOO_LONG", "message": "Product name exceeds 500 characters."})
    for field in ("price", "sale_price"):
        value = str(normalized.get(field, "")).strip().replace(",", "")
        if value:
            value = re.sub(r"^[^\d-]+", "", value)
            try:
                decimal = Decimal(value)
                if decimal < 0:
                    raise InvalidOperation
                normalized[field] = format(decimal, "f")
            except (InvalidOperation, ValueError):
                errors.append({"field": field, "code": "PRICE_INVALID", "message": "Price must be a non-negative number."})
    stock = str(normalized.get("stock_quantity", "")).strip()
    if stock:
        if not re.fullmatch(r"\d+", stock):
            errors.append({"field": "stock_quantity", "code": "QUANTITY_INVALID", "message": "Stock quantity must be a non-negative whole number."})
        else:
            normalized["stock_quantity"] = int(stock)
    currency = str(normalized.get("currency", "")).strip().upper()
    if currency:
        if not re.fullmatch(r"[A-Z]{3}", currency):
            errors.append({"field": "currency", "code": "CURRENCY_INVALID", "message": "Currency must be a three-letter code."})
        normalized["currency"] = currency
    for field in ("image_url", "product_url"):
        value = str(normalized.get(field, "")).strip()
        if value and not _is_url(value):
            errors.append({"field": field, "code": "URL_INVALID", "message": "Only absolute HTTP or HTTPS URLs are accepted."})
    return normalized, errors, warnings


def validate_rows(source_rows: list[dict[str, str]], mapping: dict[str, str]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    rows: list[dict[str, Any]] = []
    sku_counts: Counter[str] = Counter()
    currencies: Counter[str] = Counter()
    for index, source in enumerate(source_rows, start=2):
        normalized, errors, warnings = _validate_row(source, mapping)
        sku = str(normalized.get("sku", "")).strip().casefold()
        if sku:
            sku_counts[sku] += 1
        currency = str(normalized.get("currency", "")).strip()
        if currency and not any(error["field"] == "currency" for error in errors):
            currencies[currency] += 1
        identity_seed = f"sku:{sku}" if sku else f"fallback:{str(normalized.get('name', '')).strip().casefold()}|{str(normalized.get('product_url', '')).strip().casefold()}"
        identity = hashlib.sha256(identity_seed.encode()).hexdigest()[:48]
        preview = {key: ({attribute: safe_cell(str(value)) for attribute, value in value.items()} if key == "attributes" and isinstance(value, dict) else safe_cell(str(value))) for key, value in normalized.items()}
        rows.append({"source_row_number": index, "source_identity": identity, "source_data": source, "normalized_data": normalized, "safe_preview": preview, "errors": errors, "warnings": warnings})
    global_warnings: list[dict[str, Any]] = []
    for row in rows:
        sku = str(row["normalized_data"].get("sku", "")).strip().casefold()
        if sku and sku_counts[sku] > 1:
            row["warnings"].append({"field": "sku", "code": "DUPLICATE_SKU", "message": "This SKU appears more than once in the catalog."})
    if len(currencies) > 1:
        global_warnings.append({"code": "MIXED_CURRENCIES", "message": "The catalog contains multiple currencies.", "values": sorted(currencies)})
        for row in rows:
            if row["normalized_data"].get("currency"):
                row["warnings"].append({"field": "currency", "code": "MIXED_CURRENCIES", "message": "Review currency consistency before confirming."})
    for row in rows:
        row["validation_status"] = "rejected" if row["errors"] else "warning" if row["warnings"] else "valid"
    return rows, global_warnings


def parse_catalog(data: bytes, max_rows: int = 20_000, max_cell_chars: int = 20_000, max_columns: int = 100) -> CatalogParseResult:
    text, encoding = decode_csv(data)
    dialect = detect_dialect(text)
    try:
        reader = csv.reader(io.StringIO(text, newline=""), dialect)
        raw_headers = next(reader)
    except (StopIteration, csv.Error) as error:
        raise CatalogError("CSV_HEADER_MISSING", "The CSV header row is missing or malformed.") from error
    headers = [header.strip() for header in raw_headers]
    if not headers or any(not header for header in headers):
        raise CatalogError("CSV_HEADER_MISSING", "Every CSV column must have a header.")
    if len(headers) > max_columns:
        raise CatalogError("CSV_COLUMN_LIMIT_EXCEEDED", f"The catalog exceeds the {max_columns} column limit.")
    normalized_headers = [normalize_header(header) for header in headers]
    duplicates = sorted({header for header in normalized_headers if normalized_headers.count(header) > 1})
    if duplicates:
        raise CatalogError("CSV_DUPLICATE_HEADERS", f"Duplicate or equivalent headers are not supported: {', '.join(duplicates)}")
    source_rows: list[dict[str, str]] = []
    try:
        for index, values in enumerate(reader, start=2):
            if index - 1 > max_rows:
                raise CatalogError("CSV_ROW_LIMIT_EXCEEDED", f"The catalog exceeds the {max_rows} row limit.")
            if len(values) != len(headers):
                raise CatalogError("CSV_ROW_WIDTH_INVALID", f"Row {index} has {len(values)} cells; expected {len(headers)}.")
            if any(len(value) > max_cell_chars for value in values):
                raise CatalogError("CSV_CELL_LIMIT_EXCEEDED", f"Row {index} contains a cell larger than {max_cell_chars} characters.")
            if any(value.strip() for value in values):
                source_rows.append(dict(zip(headers, values, strict=True)))
    except csv.Error as error:
        raise CatalogError("CSV_MALFORMED", f"CSV parsing failed near row {reader.line_num}.") from error
    if not source_rows:
        raise CatalogError("CSV_NO_DATA", "The catalog has no product rows.")
    mapping, confidence, unmapped, ambiguous = detect_mapping(headers, source_rows)
    rows, warnings = validate_rows(source_rows, mapping)
    return CatalogParseResult(encoding, dialect.delimiter, getattr(dialect, "quotechar", None), newline_style(text), headers, mapping, confidence, unmapped, ambiguous, rows, warnings)
