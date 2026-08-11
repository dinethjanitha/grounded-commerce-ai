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
});
