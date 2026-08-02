import pytest

from app.catalog import CatalogError, parse_catalog, safe_cell


def test_standard_catalog_maps_headers_and_validates_rows():
    result = parse_catalog(b"Product Name,SKU,Price,Currency,Qty,Product URL\nShirt,SH-1,19.95,USD,4,https://shop.test/shirt\n")
    assert result.column_mapping["Product Name"] == "name"
    assert result.column_mapping["SKU"] == "sku"
    assert result.column_mapping["Qty"] == "stock_quantity"
    assert result.counts == {"valid": 1, "warning": 0, "rejected": 0}


def test_bom_semicolon_and_quoted_multiline_fields_are_supported():
    data = "Item Name;Item Code;Details;Sale Price\r\nWidget;W-1;\"Line one\r\nLine two\";12.50\r\n".encode("utf-8-sig")
    result = parse_catalog(data)
    assert result.encoding == "utf-8-sig"
    assert result.delimiter == ";"
    assert result.newline_style == "crlf"
    assert result.rows[0]["normalized_data"]["description"] == "Line one\r\nLine two"


def test_duplicate_normalized_headers_are_rejected():
    with pytest.raises(CatalogError) as error:
        parse_catalog(b"Product Name,product-name\nOne,Two\n")
    assert error.value.code == "CSV_DUPLICATE_HEADERS"


def test_missing_product_name_mapping_is_kept_for_human_review():
    result = parse_catalog(b"SKU,Price\nA-1,10\n")
    assert "name" not in result.column_mapping.values()
    assert result.counts == {"valid": 0, "warning": 0, "rejected": 1}
    assert result.rows[0]["errors"][0]["code"] == "NAME_REQUIRED"


def test_brand_sale_price_pipe_and_windows_1252_are_supported():
    data = "Product|Maker|Sale Price|Description\r\nCaf\xe9 mug|Acme|9.50|Cr\xe8me finish\r\n".encode("cp1252")
    result = parse_catalog(data)
    assert result.encoding == "windows-1252"
    assert result.delimiter == "|"
    assert result.column_mapping["Maker"] == "brand"
    assert result.column_mapping["Sale Price"] == "sale_price"
    assert result.rows[0]["normalized_data"]["sale_price"] == "9.50"


def test_invalid_values_duplicates_and_mixed_currencies_are_reported():
    result = parse_catalog(
        b"Product,SKU,Price,Currency,Quantity,Image URL\n"
        b"One,DUP,nope,USD,-1,not-a-url\n"
        b"Two,DUP,12,EUR,2,https://cdn.test/two.jpg\n"
    )
    assert result.counts["rejected"] == 1
    assert result.counts["warning"] == 1
    assert {error["code"] for error in result.rows[0]["errors"]} >= {"PRICE_INVALID", "QUANTITY_INVALID", "URL_INVALID"}
    assert any(warning["code"] == "DUPLICATE_SKU" for warning in result.rows[0]["warnings"])
    assert result.warnings[0]["code"] == "MIXED_CURRENCIES"


def test_formula_values_are_neutralized_only_in_safe_preview():
    result = parse_catalog(b"Product,SKU,Description\n=cmd|' /C calc'!A0,S-1,@SUM(A1:A2)\n")
    row = result.rows[0]
    assert row["source_data"]["Product"].startswith("=")
    assert row["safe_preview"]["name"].startswith("'=")
    assert row["safe_preview"]["description"].startswith("'@")
    assert safe_cell("regular") == "regular"


def test_row_and_cell_limits_are_enforced():
    with pytest.raises(CatalogError) as rows_error:
        parse_catalog(b"Product,SKU\nOne,A\nTwo,B\n", max_rows=1)
    assert rows_error.value.code == "CSV_ROW_LIMIT_EXCEEDED"
    with pytest.raises(CatalogError) as cell_error:
        parse_catalog(b"Product,SKU\nLong value,A\n", max_cell_chars=4)
    assert cell_error.value.code == "CSV_CELL_LIMIT_EXCEEDED"
    with pytest.raises(CatalogError) as columns_error:
        parse_catalog(b"Product,SKU,Price\nOne,A,1\n", max_columns=2)
    assert columns_error.value.code == "CSV_COLUMN_LIMIT_EXCEEDED"


def test_malformed_or_unsupported_encoding_is_rejected():
    with pytest.raises(CatalogError) as error:
        parse_catalog(b"Product\x00\nOne\x00\n")
    assert error.value.code == "CSV_ENCODING_UNSUPPORTED"
