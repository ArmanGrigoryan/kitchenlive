// Pure kitchen rules (no database access) so they are easy to test. Money is integer cents; times are Date objects (UTC instants).

export type OrderStatus = "PLACED" | "ACCEPTED" | "PREPARING" | "READY" | "COMPLETED" | "CANCELLED";
export type ItemStatus = "PENDING" | "READY";

export const MAX_QTY = 20;
export const MAX_LINES = 30;

export const isOpen = (s: OrderStatus) => s !== "COMPLETED" && s !== "CANCELLED";
/** Orders shown on the kitchen screen: everything that still needs work or hand-over. */
export const onKitchenScreen = (s: OrderStatus) => s === "PLACED" || s === "ACCEPTED" || s === "PREPARING" || s === "READY";

// ---- Workflow ----

export type MoveCheck = "OK" | "BAD_TRANSITION";
/** PLACED -> ACCEPTED -> PREPARING -> READY -> COMPLETED. An order can be cancelled until it is ready. */
export function checkMove(from: OrderStatus, to: OrderStatus): MoveCheck {
  const ok: Record<OrderStatus, OrderStatus[]> = {
    PLACED: ["ACCEPTED", "CANCELLED"],
    ACCEPTED: ["PREPARING", "CANCELLED"],
    PREPARING: ["READY", "CANCELLED"],
    READY: ["COMPLETED"],
    COMPLETED: [],
    CANCELLED: [],
  };
  return ok[from].includes(to) ? "OK" : "BAD_TRANSITION";
}

/** Items can only be marked ready while the order is being prepared. */
export const canMarkItems = (s: OrderStatus) => s === "PREPARING";
/** When every item is ready the order becomes ready. */
export const allItemsReady = (items: { status: ItemStatus }[]) => items.length > 0 && items.every((i) => i.status === "READY");

// ---- Prices ----

export type Line = { quantity: number; unitCents: number };
export const lineCents = (l: Line) => l.quantity * l.unitCents;
export const orderTotal = (lines: Line[]) => lines.reduce((s, l) => s + lineCents(l), 0);
/** Price of one piece: the menu price plus the chosen modifiers. */
export const unitPrice = (priceCents: number, extras: number[]) => priceCents + extras.reduce((s, e) => s + e, 0);

export type OrderCheck = "OK" | "EMPTY" | "BAD_QTY" | "TOO_MANY_LINES";
/** 1 to 30 lines, each 1 to 20 pieces. */
export function checkOrder(lines: { quantity: number }[]): OrderCheck {
  if (lines.length === 0) return "EMPTY";
  if (lines.length > MAX_LINES) return "TOO_MANY_LINES";
  return lines.every((l) => Number.isInteger(l.quantity) && l.quantity >= 1 && l.quantity <= MAX_QTY) ? "OK" : "BAD_QTY";
}

// ---- Timers and targets ----

/** The order's target in minutes: the longest item preparation time plus the base minutes. */
export const targetMinutes = (itemMinutes: number[], baseMinutes: number) => Math.max(0, ...itemMinutes) + baseMinutes;

/** Minutes between two instants (not rounded). */
export const minutesBetween = (a: Date, b: Date) => (b.getTime() - a.getTime()) / 60_000;
/** Whole seconds elapsed since `since`, never negative: what the kitchen timer shows. */
export const elapsedSeconds = (since: Date, now: Date) => Math.max(0, Math.floor((now.getTime() - since.getTime()) / 1000));
/** 7:05 style timer text (m:ss, or h:mm:ss from one hour). */
export function formatTimer(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}

export type Priority = "FLAGGED" | "LATE" | "SOON" | "NORMAL";
/**
 * Priority indicator: a flagged order first, then late (past the target), then "soon late" (past `warnPct` percent of the target).
 * The clock runs from when the order was placed until it is ready.
 */
export function priority(o: { flagged: boolean; placedAt: Date; readyAt: Date | null; targetMinutes: number; status: OrderStatus }, warnPct: number, now: Date): Priority {
  if (o.flagged) return "FLAGGED";
  if (!isOpen(o.status) || o.status === "READY") return "NORMAL";
  const elapsed = minutesBetween(o.placedAt, now);
  if (elapsed > o.targetMinutes) return "LATE";
  return elapsed >= (o.targetMinutes * warnPct) / 100 ? "SOON" : "NORMAL";
}

/** An order is late when it was not ready within its target (still open, or ready later than the target). */
export function wasLate(o: { placedAt: Date; readyAt: Date | null; targetMinutes: number; status: OrderStatus }, now: Date): boolean {
  if (o.status === "CANCELLED") return false;
  const end = o.readyAt ?? (o.status === "COMPLETED" ? null : now);
  return end != null && minutesBetween(o.placedAt, end) > o.targetMinutes;
}

// ---- Statistics ----

export const mean = (xs: number[]) => (xs.length === 0 ? 0 : Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10);

/** Orders per hour of the day (0-23) in a time zone. */
export function busiestHours(placed: Date[], tz: string): { hour: number; count: number }[] {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hourCycle: "h23", hour: "2-digit" });
  const counts = Array.from({ length: 24 }, (_, hour) => ({ hour, count: 0 }));
  for (const d of placed) counts[Number(f.format(d))].count++;
  return counts;
}

export const throughput = (completedAt: Date[], now: Date, hours = 1) => Math.round((completedAt.filter((t) => t.getTime() > now.getTime() - hours * 3_600_000 && t <= now).length / hours) * 10) / 10;

/** Does an order item belong to the filtered station (or is no filter set)? */
export const matchesStation = (itemStationId: string, filter: string | null) => !filter || itemStationId === filter;

export const validLabel = (s: string) => s.trim().length >= 1 && s.trim().length <= 20;
