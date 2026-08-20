import { describe, expect, it, vi } from 'vitest';

vi.stubGlobal('__WIDGET_API_ORIGIN__', 'https://api.example.com');
vi.stubGlobal('__WIDGET_DEV_OVERRIDE__', false);

describe('widget host', () => {
  it('registers once with a closed shadow root', async () => {
    await import('./widget');
    const ctor = customElements.get('triplew-chat-widget-v1');
    expect(ctor).toBeTruthy();
    const element = document.createElement('triplew-chat-widget-v1');
    document.body.appendChild(element);
    expect(element.shadowRoot).toBeNull();
    expect(() => customElements.define('triplew-chat-widget-v1', ctor!)).toThrow();
  });

  it('accepts only HTTPS product media and links', () => {
    return import('./widget').then(({ safeHttps }) => {
      expect(safeHttps('https://shop.example/product')).toBe('https://shop.example/product');
      expect(safeHttps('http://shop.example/product')).toBeNull();
      expect(safeHttps('javascript:alert(1)')).toBeNull();
      expect(safeHttps('not a url')).toBeNull();
    });
  });

  it('keeps customer rendering boundaries out of the bundle source', async () => {
    const source = await import.meta.glob('./widget.ts', { query: '?raw', import: 'default', eager: true })['./widget.ts'] as string;
    expect(source).not.toContain('innerHTML');
    expect(source).not.toContain('localStorage');
    expect(source).not.toContain('tenant_id');
    expect(source).toContain('textContent');
    expect(source).toContain('citations');
    expect(source).toContain('body.events.length>0');
    expect(source).toContain("Date.now()-this.#lastSnapshotAt>=30_000");
    expect(source).toContain("'si-Latn':'Sinhala (English letters)'");
    expect(source).toContain("'ta-Latn':'Tamil (English letters)'");
    expect(source).toContain("aria-label','Chat language'");
    expect(source).toContain('#stopMessage');
    expect(source).toContain('/cancel');
    expect(source).toContain('Assistant is thinking');
    expect(source).toContain('Response stopped.');
  });
});
