# KitchenLive

A demo restaurant ordering and kitchen display system: guests order from the menu with options, a live kitchen screen shows order cards with running timers, priority and station filters, and the customer's status page follows every step.

All businesses and data are fictional. Orders are not real and nothing is charged. No personal data is stored: only a table number or a pickup name.

## Features

**Customer**
- Menu (home, EN/NL/FR) by category with options ("extra cheese +€1.00", "no onions"), a note for the kitchen, a cart with live total, eat-here or pickup with a table number or name. Prices are always computed on the server.
- Order status page (`/{lang}/order/{token}`): placed → accepted → preparing → ready → completed, the items (with a ✓ as each one is ready), an "Your order is ready!" banner, and the kitchen's *target* time (explained as a target, not a promise). It refreshes itself every 3 seconds (documented polling).
- SEO: the menu is the only public content (in the sitemap); orders, lookup, admin and login are `noindex`.

**Kitchen and admin (`/{lang}/admin`, login required, roles OWNER / STAFF = kitchen)**
- **Kitchen display**: order cards oldest first with the order number, table/name, dine-in or pickup, a **running timer from the stored placed-at time**, the target, a priority indicator (flagged / late / soon late / on time), every item with its options and notes and its station. Station and category filters. Actions: **Accept**, **Start cooking**, **Mark item ready** (the order becomes ready with its last item), **Hand over**, **Flag** (with a reason), **Cancel**.
- Dashboard (last 24 hours): open orders, orders, average cooking time, average time to ready, late orders, orders handed over in the last hour, busiest hours of the last 7 days. Order history with every stored timestamp.
- Owner: stations, menu items (price, preparation minutes, station, category, active), options per item, preparation targets (base minutes, "soon late" threshold). Staff: kitchen and history only.

**Timers are based on persisted timestamps.** Every order stores `placedAt`, `acceptedAt`, `startedAt`, `readyAt`, `completedAt` and `cancelledAt`; a CHECK constraint keeps them consistent with the status. The timer component computes elapsed time from `placedAt` and the server's clock at render time, so a reload or a second screen shows the same time (the e2e test checks that the timer keeps counting after a reload).

**Rules (tested)**
- Workflow: PLACED → ACCEPTED → PREPARING → READY → COMPLETED; cancelling until ready; no skipping and no going back; items can only be marked ready while preparing.
- Two cooks finishing the last two items at the same moment produce exactly one READY transition (per-order advisory lock); 5 simultaneous accepts → one succeeds.
- Target = longest item preparation time + base minutes (default 5). Priority: flag first, then late (past the target), then soon late (75% of the target). Late orders are counted from the stored times.
- A line is 1–20 pieces, an order 1–30 lines; modifiers must belong to the item; inactive items cannot be ordered; new prices apply to new orders only.

## Stack
Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · PostgreSQL + Prisma 7 · Auth.js v5 · Zod · Vitest · Playwright. Dictionary i18n with a key-parity check.

## Run locally
```bash
npm install
cp .env.example .env        # fill in DATABASE_URL, DIRECT_URL, AUTH_SECRET
npx prisma migrate deploy
npx prisma db seed          # demo data; also resets it
npm run dev
```
Demo logins (fake): `owner@kitchenlive.demo` (owner), `cook@kitchenlive.demo` (kitchen), password `demo1234`. The seed has orders in every state, one of them already late.

## Tests
```bash
npx vitest run              # 15 rule unit tests + 12 integration tests (use the configured database)
npm run build && npx playwright test
BASE_URL=https://your-deployment.vercel.app npx playwright test
node scripts/check-i18n.mjs
```

## Deploy
Vercel (Hobby) + Neon (free Postgres). Set `DATABASE_URL`, `DIRECT_URL`, `AUTH_SECRET`, `AUTH_TRUST_HOST=true`, `NEXT_PUBLIC_SITE_URL`.

## Limitations
Polling (about 3–4 s) instead of WebSockets, no sound alert on new orders, no printer/ticket integration, no payments, menu names are entered once for all languages, no per-station item completion (an item is ready or not), the busiest-hours table uses the Brussels time zone.
