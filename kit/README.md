# Client-site kit

Everything a client website needs to connect to the Tomorrow Web dashboard. All of it is free:
the widgets call database functions directly (no servers, no monthly fees).

## 1. The site kit script (`public/tw.js`, served at `/tw.js`)

Add once per site, before `</body>`:

```html
<script src="https://tomorrowweb.netlify.app/tw.js" data-site="SITE_KEY" defer></script>
```

The site key is in the portal under **Website kit**. That alone switches on cookie-free visitor
analytics (owner-only in the dashboard). Then place any feature where it should appear:

| Element | Module | What it shows |
| --- | --- | --- |
| `<div data-tw="booking"></div>` | Online booking | Services, free slots, booking request |
| `<div data-tw="form" data-form="enquiry"></div>` | Forms & inbox | A form built in the portal (by its short name) |
| `<div data-tw="reviews" data-limit="6"></div>` | Reviews | Approved reviews + “leave a review” (`data-form="off"` to hide the form) |
| `<div data-tw="reservation"></div>` | Table reservations | Date, party size, free times, request |
| `<div data-tw="events"></div>` | Events & RSVP | Upcoming events with RSVP and a check-in code |

Options on the script tag: `data-analytics="off"`, `data-accent="#ff5a36"`, `data-theme="dark"`.

Security: every function checks that the request comes from one of the site's **allowed origins**
(set on the site in admin → Clients), that the module is switched on, and rate-limits by a hashed IP.
Forms carry a hidden honeypot field; bot submissions go to the Spam tab.

## 2. Local SEO

Portal → **Website kit** generates `LocalBusiness` structured data (address, phone, opening hours)
to paste into the page `<head>`.

## 3. Online store (`store/`)

Astro pages and `commerce.ts` for a full storefront (catalogue, cart, checkout, tracking). See
`store/README.md`. Verified in CI by `scripts/check-kit.sh`.

The old CMS kit (content blocks and blog) was removed: website text is edited by Tomorrow Web through
change requests, not by clients.
