import { describe, it, expect } from 'vitest';
import { parseProductContent } from './product-content-parser.js';

describe('parseProductContent', () => {
  it('parses standard product content lines accurately', () => {
    const content = `Product: iPhone 12
SKU: APL-IP12
Brand: Apple
Price: $799.00
Sale price: $699.00
Currency: USD
Stock: 25
Availability: in stock
Category: Smartphones
Product URL: https://example.com/iphone-12
Image URL: https://example.com/iphone-12.jpg
Description: 5G speed. A14 Bionic chip.`;

    const parsed = parseProductContent(content, 'iPhone 12');
    expect(parsed.name).toBe('iPhone 12');
    expect(parsed.sku).toBe('APL-IP12');
    expect(parsed.brand).toBe('Apple');
    expect(parsed.price).toBe('799.00');
    expect(parsed.sale_price).toBe('699.00');
    expect(parsed.currency).toBe('USD');
    expect(parsed.stock_quantity).toBe(25);
    expect(parsed.availability).toBe('in_stock');
    expect(parsed.category).toBe('Smartphones');
    expect(parsed.product_url).toBe('https://example.com/iphone-12');
    expect(parsed.image_url).toBe('https://example.com/iphone-12.jpg');
    expect(parsed.description).toBe('5G speed. A14 Bionic chip.');
  });

  it('falls back to title when Product line is missing', () => {
    const content = `Brand: Apple
Price: 799.00`;
    const parsed = parseProductContent(content, 'iPhone 12 Pro');
    expect(parsed.name).toBe('iPhone 12 Pro');
    expect(parsed.brand).toBe('Apple');
    expect(parsed.price).toBe('799.00');
  });

  it('preserves existing structured metadata like source tracing', () => {
    const existing = {
      source: { document_id: 'doc-123', catalog_import_id: 'imp-456' },
      sku: 'OLD-SKU',
      name: 'Old Name',
    };
    const content = `Product: New Name
Price: 199.99`;
    const parsed = parseProductContent(content, 'New Name', existing);
    expect(parsed.name).toBe('New Name');
    expect(parsed.sku).toBe('OLD-SKU');
    expect(parsed.price).toBe('199.99');
    expect(parsed.source).toEqual({ document_id: 'doc-123', catalog_import_id: 'imp-456' });
  });

  it('handles price with inline currency symbols', () => {
    const content = `Price: $49.99`;
    const parsed = parseProductContent(content, 'Gadget');
    expect(parsed.price).toBe('49.99');
    expect(parsed.currency).toBe('USD');
  });
});
