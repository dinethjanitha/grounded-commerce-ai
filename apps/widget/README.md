# Embeddable Web Chat Widget (`@ai-saas/widget`)

Zero-dependency TypeScript Custom Element packaged in a **closed Shadow DOM** (`adoptedStyleSheets`) so host site CSS cannot break the chat UI and widget styles never leak onto merchant storefronts.

- **Build Output:** `dist/widget.js` via Vite (~`30.97 kB` raw / ~`9.29 kB` gzip)
- **Source:** [`src/widget.ts`](src/widget.ts)

---

## Key Capabilities

- **Auto-Loader Script or Custom Element:** Bootstraps automatically from `<script data-widget-key="wpk_...">` or renders as an explicit custom element tag.
- **Multilingual UI Built-In:** Supports `en` (English), `si` (Sinhala), `si-Latn` (Singlish), `ta` (Tamil), and `ta-Latn` (Tanglish) with browser-locale auto-suggestion.
- **Verified Product Cards & Citations:** Renders structured cards (`SKU`, regular/sale prices, currency, availability, safe `https:` links, and incomplete-detail warnings) plus expandable source citations.
- **Human Takeover Status Banner:** Displays live handling state (`ai_active`, `waiting_for_team`, `human_active`, `resolved`), cursor-based reconnection recovery, and request cancellation (`Stop generating`).
- **Privacy & Lead Capture Form:** Optional pre-chat/inline contact capture with explicit disclosure, consent withdrawal, and deletion-request controls.

---

## Embedding on a Website

Include the built `widget.js` script on any page with a valid tenant public widget key (`wpk_...` created in the dashboard):

```html
<script
  async
  src="https://your-widget-cdn.example.com/widget.js"
  data-widget-key="wpk_your_32_character_widget_key"
></script>
```

For local development against `http://127.0.0.1:4000`, pass `data-api-origin="http://127.0.0.1:4000"` when dev overrides are enabled in the Vite build.

---

## Commands & Verification

```bash
# Run typecheck, Vitest suite (3 tests), Vite build, and size report
npm run verify --workspace=apps/widget

# Individual scripts
npm run typecheck --workspace=apps/widget
npm run test --workspace=apps/widget
npm run build --workspace=apps/widget
```

