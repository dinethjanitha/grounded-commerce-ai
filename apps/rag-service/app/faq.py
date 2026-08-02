import csv
import hashlib
import io
import re
from collections import Counter
from dataclasses import dataclass
from typing import Any, Literal

from .catalog import CatalogError, decode_csv, detect_dialect, normalize_header, safe_cell


MAX_SAMPLE_ROWS = 100
MAX_COLUMNS = 100
FIELDS = ("question", "answer", "category", "tags")
ALIASES = {
    "question": ("question", "faq question", "q", "query", "ask"),
    "answer": ("answer", "faq answer", "a", "response", "reply"),
    "category": ("category", "topic", "section", "group"),
    "tags": ("tags", "keywords", "labels"),
}
Q_MARK = re.compile(r"^(?:q|question)\s*[:.)]\s*(.*)$", re.IGNORECASE)
A_MARK = re.compile(r"^(?:a|answer)\s*[:.)]\s*(.*)$", re.IGNORECASE)
NEAR_DUPLICATE_THRESHOLD = 0.7


class FaqError(ValueError):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


@dataclass
class FaqParseResult:
    source_format: Literal["csv", "qa_text", "headings"]
    encoding: str
    delimiter: str | None
    quote_character: str | None
    newline_style: str
    headers: list[str]
    column_mapping: dict[str, str]
    mapping_confidence: dict[str, float]
    unmapped_columns: list[str]
    ambiguous_columns: list[dict[str, Any]]
    pairs: list[dict[str, Any]]
    warnings: list[dict[str, Any]]

    @property
    def counts(self) -> dict[str, int]:
        statuses = Counter(pair["validation_status"] for pair in self.pairs)
        return {"valid": statuses["valid"], "warning": statuses["warning"], "rejected": statuses["rejected"]}


def _decode_text(data: bytes) -> tuple[str, str]:
    if not data:
        raise FaqError("FAQ_EMPTY", "The FAQ file is empty.")
    try:
        return decode_csv(data)
    except CatalogError as error:
        raise FaqError(error.code.replace("CSV_", "FAQ_", 1), str(error)) from error


def _newline_style(text: str) -> str:
    crlf = text.count("\r\n")
    lf = text.count("\n") - crlf
    cr = text.count("\r") - crlf
    active = [name for name, count in (("crlf", crlf), ("lf", lf), ("cr", cr)) if count]
    if len(active) > 1:
        return "mixed"
    return active[0] if active else "none"


def _detect_dialect(text: str):
    try:
        return detect_dialect(text)
    except CatalogError as error:
        raise FaqError(error.code.replace("CSV_", "FAQ_", 1), str(error)) from error


def _score(header: str, field: str, values: list[str]) -> float:
    normalized = normalize_header(header)
    aliases = ALIASES[field]
    if normalized in aliases:
        base = 0.88 if normalized != field else 0.94
    else:
        header_tokens = set(normalized.split())
        overlap = max((len(header_tokens & set(alias.split())) / max(len(header_tokens | set(alias.split())), 1) for alias in aliases), default=0)
        base = overlap * 0.55
    present = [value.strip() for value in values if value.strip()]
    if not present:
        return round(base, 3)
    sample = present[:MAX_SAMPLE_ROWS]
    avg_len = sum(len(value) for value in sample) / len(sample)
    unique_ratio = len(set(sample)) / len(sample)
    if field == "answer":
        base += 0.3 if avg_len > 60 else 0.08
    elif field == "question":
        question_ratio = sum("?" in value for value in sample) / len(sample)
        base += 0.22 * question_ratio + (0.1 if avg_len <= 250 else 0)
    elif field == "category":
        base += 0.24 * (1 - min(unique_ratio, 1.0)) if unique_ratio < 0.6 else 0
    elif field == "tags":
        base += 0.26 * (sum(bool(re.search(r"[,;]", value)) for value in sample) / len(sample))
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


def _parse_csv_pairs(text: str, dialect, max_pairs: int, max_cell_chars: int):
    try:
        reader = csv.reader(io.StringIO(text, newline=""), dialect)
        raw_headers = next(reader)
    except (StopIteration, csv.Error) as error:
        raise FaqError("FAQ_HEADER_MISSING", "The FAQ header row is missing or malformed.") from error
    headers = [header.strip() for header in raw_headers]
    if len(headers) > MAX_COLUMNS:
        raise FaqError("FAQ_COLUMN_LIMIT_EXCEEDED", f"The FAQ source exceeds the {MAX_COLUMNS} column limit.")
    if not headers or any(not header for header in headers):
        raise FaqError("FAQ_HEADER_MISSING", "Every FAQ column must have a header.")
    normalized_headers = [normalize_header(header) for header in headers]
    duplicates = sorted({header for header in normalized_headers if normalized_headers.count(header) > 1})
    if duplicates:
        raise FaqError("FAQ_DUPLICATE_HEADERS", f"Duplicate or equivalent headers are not supported: {', '.join(duplicates)}")
    source_rows: list[dict[str, str]] = []
    try:
        for index, values in enumerate(reader, start=2):
            if index - 1 > max_pairs:
                raise FaqError("FAQ_PAIR_LIMIT_EXCEEDED", f"The FAQ source exceeds the {max_pairs} pair limit.")
            if len(values) != len(headers):
                raise FaqError("FAQ_ROW_WIDTH_INVALID", f"Row {index} has {len(values)} cells; expected {len(headers)}.")
            if any(len(value) > max_cell_chars for value in values):
                raise FaqError("FAQ_CELL_LIMIT_EXCEEDED", f"Row {index} contains a cell larger than {max_cell_chars} characters.")
            if any(value.strip() for value in values):
                source_rows.append(dict(zip(headers, values, strict=True)))
    except csv.Error as error:
        raise FaqError("FAQ_MALFORMED", f"CSV parsing failed near row {reader.line_num}.") from error
    if not source_rows:
        raise FaqError("FAQ_NO_DATA", "The FAQ source has no rows.")
    mapping, confidence, unmapped, ambiguous = detect_mapping(headers, source_rows)
    if "question" not in mapping.values() or "answer" not in mapping.values():
        raise FaqError("FAQ_REQUIRED_MAPPING_MISSING", "Question and answer columns could not be identified with enough confidence.")
    raw_pairs = []
    for row in source_rows:
        raw_pairs.append({
            "question": row.get(next(header for header, field in mapping.items() if field == "question"), ""),
            "answer": row.get(next(header for header, field in mapping.items() if field == "answer"), ""),
            "category": row.get(next((header for header, field in mapping.items() if field == "category"), ""), ""),
            "tags": row.get(next((header for header, field in mapping.items() if field == "tags"), ""), ""),
            "source_data": row,
        })
    return headers, mapping, confidence, unmapped, ambiguous, raw_pairs


def _parse_qa_text_pairs(text: str, max_pairs: int, max_cell_chars: int):
    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    pairs: list[dict[str, Any]] = []
    current: dict[str, Any] | None = None
    mode: str | None = None
    for raw_line in lines:
        line = raw_line.strip()
        q_match = Q_MARK.match(line)
        a_match = A_MARK.match(line)
        if q_match:
            if current is not None:
                pairs.append(current)
                if len(pairs) > max_pairs:
                    raise FaqError("FAQ_PAIR_LIMIT_EXCEEDED", f"The FAQ source exceeds the {max_pairs} pair limit.")
            current = {"question": q_match.group(1).strip(), "answer_lines": []}
            mode = "question"
        elif a_match:
            if current is None:
                current = {"question": "", "answer_lines": []}
            elif current.get("answer_lines"):
                pairs.append(current)
                if len(pairs) > max_pairs:
                    raise FaqError("FAQ_PAIR_LIMIT_EXCEEDED", f"The FAQ source exceeds the {max_pairs} pair limit.")
                current = {"question": "", "answer_lines": []}
            current["answer_lines"] = [a_match.group(1).strip()] if a_match.group(1).strip() else []
            mode = "answer"
        elif mode == "answer" and current is not None:
            current["answer_lines"].append(raw_line)
        elif mode == "question" and current is not None and line:
            current["question"] = f"{current['question']} {line}".strip()
    if current is not None:
        pairs.append(current)
    if not pairs:
        raise FaqError("FAQ_NO_PAIRS", "No question/answer pairs were found in the source text.")
    if len(pairs) > max_pairs:
        raise FaqError("FAQ_PAIR_LIMIT_EXCEEDED", f"The FAQ source exceeds the {max_pairs} pair limit.")
    result = []
    for pair in pairs:
        answer = "\n".join(pair["answer_lines"]).strip()
        if len(pair["question"]) > max_cell_chars or len(answer) > max_cell_chars:
            raise FaqError("FAQ_CELL_LIMIT_EXCEEDED", f"An FAQ block exceeds the {max_cell_chars} character limit.")
        result.append({"question": pair["question"], "answer": answer, "category": "", "tags": "",
                       "source_data": {"question": pair["question"], "answer": answer}})
    return result


def _parse_headings_pairs(text: str, max_pairs: int, max_cell_chars: int):
    blocks = re.split(r"\n\s*\n", text.replace("\r\n", "\n").replace("\r", "\n").strip())
    pairs = []
    for block in blocks:
        lines = [line.strip() for line in block.splitlines() if line.strip()]
        if not lines:
            continue
        heading = re.sub(r"^#{1,6}\s+", "", lines[0]).strip()
        body = "\n".join(lines[1:]).strip()
        if len(heading) > max_cell_chars or len(body) > max_cell_chars:
            raise FaqError("FAQ_CELL_LIMIT_EXCEEDED", f"An FAQ block exceeds the {max_cell_chars} character limit.")
        pairs.append({"question": heading, "answer": body, "category": "", "tags": "", "source_data": {"question": heading, "answer": body}})
    if not pairs:
        raise FaqError("FAQ_NO_PAIRS", "No question/answer blocks were found in the source text.")
    if len(pairs) > max_pairs:
        raise FaqError("FAQ_PAIR_LIMIT_EXCEEDED", f"The FAQ source exceeds the {max_pairs} pair limit.")
    return pairs


def _normalize_tags(value: Any) -> list[str]:
    if isinstance(value, list):
        return [str(item).strip() for item in value if str(item).strip()]
    text = str(value or "")
    return [tag.strip() for tag in re.split(r"[;,]", text) if tag.strip()]


def _normalize_question_key(question: str) -> str:
    return re.sub(r"[^\w\s]", "", question.strip().casefold())


def _question_key(question: str) -> str:
    return re.sub(r"\s+", " ", _normalize_question_key(question)).strip()


def _validate_pair(source: dict[str, Any], max_cell_chars: int, corrections: dict[str, Any] | None = None) -> tuple[dict[str, Any], list[dict[str, str]], list[dict[str, str]]]:
    normalized = {
        "question": str(source.get("question", "")).strip(),
        "answer": str(source.get("answer", "")).strip(),
        "category": str(source.get("category", "")).strip(),
        "tags": _normalize_tags(source.get("tags", "")),
    }
    normalized.update(corrections or {})
    if "tags" in (corrections or {}):
        normalized["tags"] = _normalize_tags(normalized["tags"])
    errors: list[dict[str, str]] = []
    warnings: list[dict[str, str]] = []
    if not normalized["question"]:
        errors.append({"field": "question", "code": "QUESTION_REQUIRED", "message": "A question is required."})
    elif len(normalized["question"]) > 2_000:
        errors.append({"field": "question", "code": "QUESTION_TOO_LONG", "message": "Question exceeds 2000 characters."})
    if not normalized["answer"]:
        errors.append({"field": "answer", "code": "ANSWER_REQUIRED", "message": "An answer is required."})
    elif len(normalized["answer"]) > max_cell_chars:
        errors.append({"field": "answer", "code": "ANSWER_TOO_LONG", "message": f"Answer exceeds {max_cell_chars} characters."})
    if len(normalized["category"]) > 100:
        errors.append({"field": "category", "code": "CATEGORY_TOO_LONG", "message": "Category exceeds 100 characters."})
    return normalized, errors, warnings


def validate_pairs(raw_pairs: list[dict[str, Any]], max_cell_chars: int) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    pairs: list[dict[str, Any]] = []
    for index, source in enumerate(raw_pairs, start=1):
        normalized, errors, warnings = _validate_pair(source, max_cell_chars)
        key = _question_key(normalized["question"]) if normalized["question"] else ""
        identity_seed = f"question:{key}" if key else f"fallback:{index}:{normalized['answer'][:64].casefold()}"
        identity = hashlib.sha256(identity_seed.encode()).hexdigest()[:48]
        safe_preview = {
            "question": safe_cell(normalized["question"]),
            "answer": safe_cell(normalized["answer"]),
            "category": safe_cell(normalized["category"]),
            "tags": normalized["tags"],
        }
        pairs.append({
            "source_pair_number": index, "source_identity": identity, "source_data": source,
            "normalized_data": normalized, "safe_preview": safe_preview, "errors": errors,
            "warnings": warnings, "question_key": key, "duplicate_of": None, "conflict_with": None,
        })

    by_key: dict[str, int] = {}
    buckets: dict[str, list[int]] = {}
    for position, pair in enumerate(pairs):
        key = pair["question_key"]
        if not key:
            continue
        first_word = key.split(" ", 1)[0] if key else ""
        buckets.setdefault(first_word, []).append(position)
        if key in by_key:
            first_position = by_key[key]
            first_pair = pairs[first_position]
            if pair["normalized_data"]["answer"].strip().casefold() == first_pair["normalized_data"]["answer"].strip().casefold():
                pair["warnings"].append({"field": "question", "code": "DUPLICATE_QUESTION", "message": "This question already appears earlier in the source."})
                pair["duplicate_of"] = first_pair["source_pair_number"]
            else:
                pair["warnings"].append({"field": "answer", "code": "CONFLICTING_ANSWER", "message": "This question repeats with a different answer and needs review."})
                first_pair["warnings"].append({"field": "answer", "code": "CONFLICTING_ANSWER", "message": "This question repeats with a different answer and needs review."})
                pair["conflict_with"] = first_pair["source_pair_number"]
                first_pair["conflict_with"] = pair["source_pair_number"]
        else:
            by_key[key] = position

    for first_word, positions in buckets.items():
        for a in range(len(positions)):
            for b in range(a + 1, len(positions)):
                left, right = pairs[positions[a]], pairs[positions[b]]
                if left["question_key"] == right["question_key"]:
                    continue
                left_tokens, right_tokens = set(left["question_key"].split()), set(right["question_key"].split())
                if not left_tokens or not right_tokens:
                    continue
                similarity = len(left_tokens & right_tokens) / len(left_tokens | right_tokens)
                if similarity >= NEAR_DUPLICATE_THRESHOLD:
                    right["warnings"].append({"field": "question", "code": "NEAR_DUPLICATE_QUESTION", "message": "This question closely resembles an earlier one and needs review."})
                    if right["duplicate_of"] is None:
                        right["duplicate_of"] = left["source_pair_number"]

    global_warnings: list[dict[str, Any]] = []
    for pair in pairs:
        pair.pop("question_key", None)
        pair["validation_status"] = "rejected" if pair["errors"] else "warning" if pair["warnings"] else "valid"
        codes = {warning["code"] for warning in pair["warnings"]}
        pair["confidence"] = 0.0 if pair["errors"] else 0.5 if "CONFLICTING_ANSWER" in codes else NEAR_DUPLICATE_THRESHOLD if "NEAR_DUPLICATE_QUESTION" in codes else 1.0
    return pairs, global_warnings


def parse_faq(data: bytes, source_format: Literal["csv", "qa_text", "headings"], max_pairs: int = 5_000, max_cell_chars: int = 20_000) -> FaqParseResult:
    text, encoding = _decode_text(data)
    newline_style = _newline_style(text)
    if source_format == "csv":
        dialect = _detect_dialect(text)
        headers, mapping, confidence, unmapped, ambiguous, raw_pairs = _parse_csv_pairs(text, dialect, max_pairs, max_cell_chars)
        delimiter = dialect.delimiter
        quote_character = getattr(dialect, "quotechar", None)
    elif source_format == "qa_text":
        raw_pairs = _parse_qa_text_pairs(text, max_pairs, max_cell_chars)
        headers, mapping, confidence, unmapped, ambiguous = [], {}, {}, [], []
        delimiter, quote_character = None, None
    elif source_format == "headings":
        raw_pairs = _parse_headings_pairs(text, max_pairs, max_cell_chars)
        headers, mapping, confidence, unmapped, ambiguous = [], {}, {}, [], []
        delimiter, quote_character = None, None
    else:
        raise FaqError("FAQ_SOURCE_FORMAT_UNSUPPORTED", f"Unsupported FAQ source format: {source_format}")
    pairs, warnings = validate_pairs(raw_pairs, max_cell_chars)
    return FaqParseResult(source_format, encoding, delimiter, quote_character, newline_style, headers, mapping, confidence, unmapped, ambiguous, pairs, warnings)
