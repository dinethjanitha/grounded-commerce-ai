/**
 * Utility to parse structured product fields from multiline content text and title.
 * Ensures structured_data (name, sku, brand, price, sale_price, etc.) stays in sync
 * with whatever an editor or API client enters into the content text and title.
 */

function cleanValue(value: string): string {
  return value.replace(/<[^>]*>/g, '').replace(/[\u0000-\u001f]/g, '').trim();
}

function parsePrice(raw: string): { amount: string | null; inferredCurrency: string | null } {
  const trimmed = cleanValue(raw);
  if (!trimmed) return { amount: null, inferredCurrency: null };
  let inferredCurrency: string | null = null;
  let numStr = trimmed;
  if (trimmed.startsWith('$')) {
    inferredCurrency = 'USD';
    numStr = trimmed.slice(1).trim();
  } else if (trimmed.startsWith('€')) {
    inferredCurrency = 'EUR';
    numStr = trimmed.slice(1).trim();
  } else if (trimmed.startsWith('£')) {
    inferredCurrency = 'GBP';
    numStr = trimmed.slice(1).trim();
  } else if (/^[A-Za-z]{3}\s+/i.test(trimmed)) {
    inferredCurrency = trimmed.slice(0, 3).toUpperCase();
    numStr = trimmed.slice(3).trim();
  } else if (/\s+[A-Za-z]{3}$/i.test(trimmed)) {
    inferredCurrency = trimmed.slice(-3).toUpperCase();
    numStr = trimmed.slice(0, -3).trim();
  }
  return { amount: numStr || trimmed, inferredCurrency };
}

export function parseProductContent(
  content: string = '',
  title: string = '',
  existingStructured: Record<string, unknown> = {}
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...existingStructured };
  const lines = content.split(/\r?\n/);

  let parsedName: string | null = null;
  let parsedCurrency: string | null = null;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const colonIndex = trimmed.indexOf(':');
    if (colonIndex <= 0) continue;

    const label = trimmed.slice(0, colonIndex).trim().toLowerCase();
    const rawVal = trimmed.slice(colonIndex + 1).trim();
    if (!rawVal) continue;

    const val = cleanValue(rawVal);
    if (!val) continue;

    switch (label) {
      case 'product':
      case 'product name':
      case 'name':
        parsedName = val;
        result.name = val;
        break;
      case 'sku':
      case 'product code':
      case 'code':
        result.sku = val;
        break;
      case 'brand':
        result.brand = val;
        break;
      case 'sale price':
      case 'sale_price':
      case 'discount price': {
        const { amount, inferredCurrency } = parsePrice(val);
        if (amount) result.sale_price = amount;
        if (inferredCurrency && !parsedCurrency) parsedCurrency = inferredCurrency;
        break;
      }
      case 'price': {
        const { amount, inferredCurrency } = parsePrice(val);
        if (amount) result.price = amount;
        if (inferredCurrency && !parsedCurrency) parsedCurrency = inferredCurrency;
        break;
      }
      case 'currency': {
        const curr = val.toUpperCase();
        if (/^[A-Z]{3}$/.test(curr)) {
          parsedCurrency = curr;
          result.currency = curr;
        }
        break;
      }
      case 'stock':
      case 'stock quantity':
      case 'stock_quantity': {
        const n = parseInt(val, 10);
        result.stock_quantity = isNaN(n) ? val : n;
        break;
      }
      case 'availability':
        result.availability = val.replace(/\s+/g, '_').toLowerCase();
        break;
      case 'category':
        result.category = val;
        break;
      case 'description':
        result.description = val;
        break;
      case 'product url':
      case 'product_url':
      case 'url':
        result.product_url = val;
        break;
      case 'image url':
      case 'image_url':
        result.image_url = val;
        break;
      default:
        break;
    }
  }

  if (parsedCurrency && !result.currency) {
    result.currency = parsedCurrency;
  }

  // Resolve product name with title priority / fallback:
  const cleanTitle = cleanValue(title);
  if (cleanTitle) {
    // If no explicit product name was parsed from content, use title
    if (!result.name) {
      result.name = cleanTitle;
    } else if (parsedName) {
      // If parsed from content, prefer title if parsedName differs only by formatting
      if (cleanTitle.toLowerCase() === parsedName.toLowerCase()) {
        result.name = cleanTitle;
      }
    }
  }

  return result;
}
