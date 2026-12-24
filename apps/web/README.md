# Web (storefront, seller center, admin)

Next.js 16 (App Router, React 19) + Tailwind 4 + next-intl (ES/EN).

## Highlights

- **Backend-for-frontend**: tokens never reach the browser. Sign-in stores the access and
  refresh tokens in httpOnly cookies; server components call the gateway with them, and
  client components go through `/api/bff/*`, which forwards to the gateway and refreshes
  expired tokens. `proxy.ts` refreshes the session on navigation.
- **Realtime**: `/api/realtime-token` hands the short-lived access token to the browser only
  for the Socket.IO handshake (chat, notification bell).
- **Pages**: home, search with facets and AI semantic fallback, product (variants, reviews,
  wishlist, ask the seller, AI similar products), stores with reputation, cart, checkout with
  a delivery email and commission brief, payment (saved cards, Stripe Elements or test cards) with a full-screen
  processing / approved / declined animation, saved payment methods, profile photo upload
  (cropped in the browser, straight to Cloudinary), orders with live tracking and
  disputes, messages, wishlist, account security (2FA, sessions, audit), seller center with
  the AI copywriter, admin console, and a floating AI shopping assistant.
- **Motion**: skeleton loaders for every main route (`loading.tsx`), a navigation progress bar,
  spinners on every pending action, toasts, and one opening animation on the home page (the trade window). All of
  it respects `prefers-reduced-motion`.
- Guest carts (`arc_cart` cookie) are merged into the account at sign-in; currency (USD/BDT) and
  language are per-visitor preferences.

- **Look**: colors, corners and buttons are tokens at the top of `src/app/globals.css`. Covers are
  drawn by `scripts/listing-art.mjs`.

## Development

```bash
npm run dev -w @arcedia/web     # http://localhost:3000, expects the gateway on :4000
npm test -w @arcedia/web
```

Environment: `GATEWAY_URL` (server-side calls), `PUBLIC_GATEWAY_URL` (browser WebSocket),
`SITE_URL` (OAuth redirects).
