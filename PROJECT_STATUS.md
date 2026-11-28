# PROJECT_STATUS – 18 KitchenLive

**Status:** complete except the limitations below.

## Links
- Repo: https://github.com/ArmanGrigoryan/kitchenlive (branch `main`)
- Live demo: https://kitchenlive-omega.vercel.app (Vercel Hobby + Neon free Postgres)
- Demo logins (fake): `owner@kitchenlive.demo` (owner), `cook@kitchenlive.demo` (kitchen), password `demo1234`

## Architecture
Same foundation as 01-17, new domain: Station, MenuItem (category, price, preparation minutes), Modifier, Order (type, label, persisted timestamps, flag, target), OrderItem (price/station/name snapshot, per-item readiness), Setting (base minutes, "soon late" threshold). Pure rules in `src/lib/rules.ts` (workflow, readiness, prices and limits, targets, timer maths and text, priority, lateness, statistics, station filter); `src/lib/kitchen.ts` is the service layer (server-side pricing, guarded transitions, per-order lock so the last two items cannot both think they are not last, filtered kitchen query, dashboard queries, menu/targets setup). A CHECK constraint ties every order status to the timestamps it needs. `src/components/Timer.tsx` renders elapsed time from the stored timestamp plus the server clock.

## Real-time approach
Documented polling: customer status page every 3 s, kitchen screen 4 s, dashboard 10 s. Verified by the e2e test (the customer's page changed after each kitchen action without a manual reload).

## Verified (actually run)
- `npx vitest run`: 27 passed (15 rules: every allowed/refused transition, readiness, prices and limits, target, timer maths/text, priority and lateness boundaries, busiest hours in the Brussels time zone, throughput, station filter; 12 integration: server-side pricing with modifiers, target from the longest item, validation of lines/quantities/label/items/modifiers, full workflow with persisted timestamps, no skipping, two simultaneous last-item completions -> one READY, 5 simultaneous accepts -> one, cancel rules, flag with reason and priority, station/category filters, customer view, dashboard numbers (cooking time, time to ready, late, throughput), setup validation and new prices applying only to new orders).
- Playwright e2e locally: 7 passed (EN/NL/FR, menu, SEO files and 404; login guard and owner-only menu; cart with options, merged lines and live total 14.50 -> 30.00, placing and the customer status page with the target text; kitchen card with options and notes, timer that ticks and keeps counting after a reload, late seeded order, station and category filters; the demo workflow accept -> start -> items ready -> ready -> hand over with the customer page following each step; flag and cancel; dashboard, history with every timestamp, owner adds a station and a menu item that appears on the public menu and disappears when deactivated).
- Playwright e2e against the production URL: 7 passed.
- `npm run build`, `npx tsc --noEmit`, `npx eslint src prisma` clean; `node scripts/check-i18n.mjs` ok.

## Known limitations
- Polling instead of WebSockets; no sound alert; no printing; no payments. Menu text is entered once for all languages.
- An item is simply ready or not (no per-station sub-steps). Dashboard figures are for the last 24 hours (rolling), busiest hours use the Brussels time zone.
- Accessibility audit / Lighthouse not run; layouts not screenshot-reviewed.
- Demo and production share one Neon database; `npx prisma db seed` resets it.

## Next action
Project 19 (DeliveryDesk).
