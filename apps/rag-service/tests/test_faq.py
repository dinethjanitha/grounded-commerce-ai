import pytest

from app.faq import FaqError, parse_faq


def test_csv_maps_question_and_answer_columns():
    result = parse_faq(
        b"Question,Answer,Category\nDo you deliver?,Yes we deliver nationwide within 3 days.,Shipping\n",
        source_format="csv",
    )
    assert result.column_mapping["Question"] == "question"
    assert result.column_mapping["Answer"] == "answer"
    assert result.column_mapping["Category"] == "category"
    assert result.counts == {"valid": 1, "warning": 0, "rejected": 0}
    assert result.pairs[0]["normalized_data"]["category"] == "Shipping"


def test_csv_without_answer_column_is_rejected():
    with pytest.raises(FaqError) as error:
        parse_faq(b"Question,Category\nDo you deliver?,Shipping\n", source_format="csv")
    assert error.value.code == "FAQ_REQUIRED_MAPPING_MISSING"


def test_qa_text_pairs_explicit_markers():
    data = b"Q: Do you deliver?\nA: Yes, nationwide.\n\nQ: What are your hours?\nA: 9 to 5.\n"
    result = parse_faq(data, source_format="qa_text")
    assert result.counts == {"valid": 2, "warning": 0, "rejected": 0}
    assert result.pairs[0]["normalized_data"]["question"] == "Do you deliver?"
    assert result.pairs[0]["normalized_data"]["answer"] == "Yes, nationwide."
    assert result.pairs[1]["normalized_data"]["answer"] == "9 to 5."


def test_qa_text_multiline_answer_is_preserved():
    data = b"Question: What is included?\nAnswer: Item one.\nItem two.\nItem three.\n"
    result = parse_faq(data, source_format="qa_text")
    assert result.pairs[0]["normalized_data"]["answer"] == "Item one.\nItem two.\nItem three."


def test_unpaired_question_is_rejected_not_guessed():
    data = b"Q: Lonely question with no answer\n\nQ: Second one\nA: Has an answer.\n"
    result = parse_faq(data, source_format="qa_text")
    assert result.pairs[0]["validation_status"] == "rejected"
    assert {error["code"] for error in result.pairs[0]["errors"]} == {"ANSWER_REQUIRED"}
    assert result.pairs[1]["validation_status"] == "valid"


def test_headings_format_pairs_heading_with_body():
    data = b"### Do you ship internationally?\nYes, to most countries.\n\n### What is your return policy?\n30 days, unused items.\n"
    result = parse_faq(data, source_format="headings")
    assert result.counts == {"valid": 2, "warning": 0, "rejected": 0}
    assert result.pairs[0]["normalized_data"]["question"] == "Do you ship internationally?"
    assert result.pairs[0]["normalized_data"]["answer"] == "Yes, to most countries."


def test_exact_duplicate_question_same_answer_is_flagged():
    data = b"Q: Do you deliver?\nA: Yes, nationwide.\n\nQ: do you deliver?\nA: Yes, nationwide.\n"
    result = parse_faq(data, source_format="qa_text")
    assert result.pairs[1]["duplicate_of"] == 1
    assert any(warning["code"] == "DUPLICATE_QUESTION" for warning in result.pairs[1]["warnings"])
    assert result.counts["warning"] == 1


def test_same_question_different_answer_is_flagged_as_conflict():
    data = b"Q: What are your hours?\nA: 9 to 5.\n\nQ: What are your hours?\nA: 24/7 online support.\n"
    result = parse_faq(data, source_format="qa_text")
    assert result.pairs[0]["conflict_with"] == 2
    assert result.pairs[1]["conflict_with"] == 1
    assert any(warning["code"] == "CONFLICTING_ANSWER" for warning in result.pairs[0]["warnings"])
    assert any(warning["code"] == "CONFLICTING_ANSWER" for warning in result.pairs[1]["warnings"])


def test_near_duplicate_questions_are_flagged():
    data = (
        b"Q: What is your return policy for shoes?\nA: 30 days.\n\n"
        b"Q: What is your return policy for shoes and boots?\nA: 30 days as well.\n"
    )
    result = parse_faq(data, source_format="qa_text")
    assert any(warning["code"] == "NEAR_DUPLICATE_QUESTION" for warning in result.pairs[1]["warnings"])
    assert result.pairs[1]["confidence"] == 0.7


def test_formula_values_are_neutralized_only_in_safe_preview():
    data = b"Q: =cmd|' /C calc'!A0\nA: @SUM(A1:A2)\n"
    result = parse_faq(data, source_format="qa_text")
    pair = result.pairs[0]
    assert pair["source_data"]["question"].startswith("=")
    assert pair["safe_preview"]["question"].startswith("'=")
    assert pair["safe_preview"]["answer"].startswith("'@")


def test_pair_limit_is_enforced():
    data = b"".join(f"Q: Question {i}\nA: Answer {i}\n\n".encode() for i in range(5))
    with pytest.raises(FaqError) as error:
        parse_faq(data, source_format="qa_text", max_pairs=3)
    assert error.value.code == "FAQ_PAIR_LIMIT_EXCEEDED"


def test_no_pairs_found_is_rejected():
    with pytest.raises(FaqError) as error:
        parse_faq(b"Just some prose with no markers at all.\n", source_format="qa_text")
    assert error.value.code == "FAQ_NO_PAIRS"


def test_answer_without_question_is_preserved_as_rejected():
    result = parse_faq(b"A: An orphan answer.\n", source_format="qa_text")
    assert result.pairs[0]["validation_status"] == "rejected"
    assert result.pairs[0]["errors"][0]["code"] == "QUESTION_REQUIRED"


def test_mixed_newlines_are_reported_deterministically():
    result = parse_faq(b"Q: One?\r\nA: Yes.\n\nQ: Two?\rA: No.\r", source_format="qa_text")
    assert result.newline_style == "mixed"
    assert result.counts["valid"] == 2


def test_oversized_text_block_is_rejected():
    with pytest.raises(FaqError) as error:
        parse_faq(b"Q: Question?\nA: 123456\n", source_format="qa_text", max_cell_chars=5)
    assert error.value.code == "FAQ_CELL_LIMIT_EXCEEDED"


def test_tags_column_is_split_into_list():
    result = parse_faq(
        b"Question,Answer,Tags\nDo you ship?,Yes.,\"shipping, delivery\"\n",
        source_format="csv",
    )
    assert result.pairs[0]["normalized_data"]["tags"] == ["shipping", "delivery"]
