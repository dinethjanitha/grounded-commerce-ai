# Visual Assets & Screenshot Guide

This directory stores UI and widget preview captures referenced by the root [`README.md`](../../README.md).

## Expected Filenames

Drop PNG screenshots with these exact filenames into `docs/assets/` so the README preview gallery renders automatically on GitHub:

| Filename | Recommended Viewport | What to Capture |
| --- | --- | --- |
| `dashboard-overview.png` | `1440x900` | Tenant Console overview (`/dashboard`) showing conversation trend charts, channel mix, recent conversations, and security posture score |
| `agent-inbox.png` | `1440x900` | Live Human Inbox (`/dashboard/inbox`) displaying an active customer conversation, AI context summary, and assignment controls |
| `commerce-orders.png` | `1440x900` | Commerce & Orders workspace (`/dashboard/orders`) showing structured product orders and bank-slip verification controls |
| `web-widget.png` | `420x700` (or crop) | Embeddable Shadow DOM web chat widget open on a storefront page displaying verified product cards and citations |

## Capture Checklist (Privacy & Security)

- Capture **only** seeded or demo tenant data—never real customer names, phone numbers, emails, bank details, or API keys.
- Use fake/sandbox widget keys (`wpk_...`) and localhost URLs (`http://localhost:3000`) when demonstrating local development setup.

