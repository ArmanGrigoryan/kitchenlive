import { randomBytes } from "node:crypto";
import { z } from "zod";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { allItemsReady, busiestHours, canMarkItems, checkMove, checkOrder, mean, minutesBetween, orderTotal, targetMinutes, throughput, unitPrice, validLabel, wasLate, type OrderStatus } from "@/lib/rules";

export class KitchenError extends Error {
  constructor(
    public code: "INVALID" | "NOT_FOUND" | "EMPTY" | "BAD_QTY" | "TOO_MANY_LINES" | "BAD_LABEL" | "BAD_TRANSITION" | "BAD_STATE" | "INACTIVE" | "DUPLICATE",
    public detail?: string,
  ) {
    super(code);
  }
}

type Tx = Prisma.TransactionClient;
export const TZ = "Europe/Brussels";
const inTx = <T>(fn: (tx: Tx) => Promise<T>) => db.$transaction(fn, { maxWait: 15_000, timeout: 30_000 });
const log = (tx: Tx, actor: string, action: string, entity: string, entityId?: string, detail?: string) => tx.activityLog.create({ data: { actor, action, entity, entityId, detail } });

export async function getSettings() {
  return (await db.setting.findUnique({ where: { id: 1 } })) ?? { id: 1, baseMinutes: 5, warnPct: 75 };
}

export const placeInput = z.object({
  type: z.enum(["DINE_IN", "PICKUP"]),
  label: z.string().trim(),
  lines: z.array(z.object({ menuItemId: z.string().min(1), quantity: z.number(), modifierIds: z.array(z.string()).max(10).default([]), note: z.string().trim().max(120).optional() })).max(60),
  locale: z.enum(["en", "nl", "fr"]).default("en"),
});

/**
 * Places an order from the menu. Prices come from the database (menu price plus the chosen modifiers), never from the client.
 * The target time is the longest item preparation time plus the base minutes. Every time is persisted so timers survive reloads.
 */
export async function placeOrder(raw: unknown, now = new Date()) {
  const p = placeInput.safeParse(raw);
  if (!p.success) throw new KitchenError("INVALID");
  const i = p.data;
  if (!validLabel(i.label)) throw new KitchenError("BAD_LABEL");
  const c = checkOrder(i.lines);
  if (c !== "OK") throw new KitchenError(c);
  const settings = await getSettings();
  const token = randomBytes(18).toString("base64url");
  return inTx(async (tx) => {
    const ids = [...new Set(i.lines.map((l) => l.menuItemId))];
    const items = await tx.menuItem.findMany({ where: { id: { in: ids } }, include: { modifiers: true } });
    if (items.length !== ids.length) throw new KitchenError("NOT_FOUND");
    const byId = new Map(items.map((m) => [m.id, m]));
    const lines = i.lines.map((l) => {
      const m = byId.get(l.menuItemId)!;
      if (!m.active) throw new KitchenError("INACTIVE", m.nameEn);
      const mods = [...new Set(l.modifierIds)].map((id) => {
        const mod = m.modifiers.find((x) => x.id === id && x.active);
        if (!mod) throw new KitchenError("NOT_FOUND");
        return mod;
      });
      return { menuItemId: m.id, stationId: m.stationId, nameSnapshot: m.nameEn, quantity: l.quantity, unitCents: unitPrice(m.priceCents, mods.map((x) => x.extraCents)), modifiers: mods.map((x) => x.nameEn).join(", "), note: l.note || null, prep: m.prepMinutes };
    });
    const order = await tx.order.create({
      data: {
        token, type: i.type, label: i.label.trim(), totalCents: orderTotal(lines), placedAt: now, targetMinutes: targetMinutes(lines.map((l) => l.prep), settings.baseMinutes), locale: i.locale,
        items: { create: lines.map((l) => ({ menuItemId: l.menuItemId, stationId: l.stationId, nameSnapshot: l.nameSnapshot, quantity: l.quantity, unitCents: l.unitCents, modifiers: l.modifiers, note: l.note })) },
      },
    });
    await log(tx, "customer", "order.placed", "Order", order.id, `#${order.orderNo} ${lines.length} line(s)`);
    return order;
  });
}

async function move(orderId: string, from: OrderStatus, to: OrderStatus, actor: string, data: Prisma.OrderUpdateManyMutationInput) {
  const o = await db.order.findUnique({ where: { id: orderId } });
  if (!o) throw new KitchenError("NOT_FOUND");
  if (checkMove(o.status as OrderStatus, to) !== "OK" || o.status !== from) throw new KitchenError("BAD_STATE");
  const res = await db.order.updateMany({ where: { id: orderId, status: from }, data: { status: to, ...data } });
  if (res.count === 0) throw new KitchenError("BAD_STATE");
  await db.activityLog.create({ data: { actor, action: `order.${to.toLowerCase()}`, entity: "Order", entityId: orderId, detail: `#${o.orderNo}` } });
}

/** The kitchen accepts the order. */
export const accept = (orderId: string, actor: string, now = new Date()) => move(orderId, "PLACED", "ACCEPTED", actor, { acceptedAt: now });
/** Cooking starts. */
export const start = (orderId: string, actor: string, now = new Date()) => move(orderId, "ACCEPTED", "PREPARING", actor, { startedAt: now });
/** The order has been handed over to the guest. */
export const complete = (orderId: string, actor: string, now = new Date()) => move(orderId, "READY", "COMPLETED", actor, { completedAt: now });

/** Cancels an order that is not ready yet. */
export async function cancel(orderId: string, actor: string, now = new Date()) {
  const o = await db.order.findUnique({ where: { id: orderId } });
  if (!o) throw new KitchenError("NOT_FOUND");
  if (checkMove(o.status as OrderStatus, "CANCELLED") !== "OK") throw new KitchenError("BAD_STATE");
  const res = await db.order.updateMany({ where: { id: orderId, status: o.status }, data: { status: "CANCELLED", cancelledAt: now } });
  if (res.count === 0) throw new KitchenError("BAD_STATE");
  await db.activityLog.create({ data: { actor, action: "order.cancelled", entity: "Order", entityId: orderId, detail: `#${o.orderNo}` } });
}

/**
 * Marks one item ready (only while the order is being prepared). When the last item is ready the order becomes READY in the same
 * transaction, so two cooks finishing the last two items at the same moment still produce exactly one READY transition.
 */
export async function markItemReady(itemId: string, actor: string, now = new Date()) {
  return inTx(async (tx) => {
    const item = await tx.orderItem.findUnique({ where: { id: itemId } });
    if (!item) throw new KitchenError("NOT_FOUND");
    // Serialise the items of one order so "is this the last item?" is always answered correctly.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"order:" + item.orderId}))`;
    const order = await tx.order.findUniqueOrThrow({ where: { id: item.orderId }, include: { items: true } });
    if (!canMarkItems(order.status as OrderStatus)) throw new KitchenError("BAD_STATE");
    const res = await tx.orderItem.updateMany({ where: { id: itemId, status: "PENDING" }, data: { status: "READY", readyAt: now } });
    if (res.count === 0) throw new KitchenError("BAD_STATE");
    const items = order.items.map((x) => (x.id === itemId ? { ...x, status: "READY" as const } : x));
    let orderReady = false;
    if (allItemsReady(items)) {
      const up = await tx.order.updateMany({ where: { id: order.id, status: "PREPARING" }, data: { status: "READY", readyAt: now } });
      orderReady = up.count === 1;
      if (orderReady) await log(tx, actor, "order.ready", "Order", order.id, `#${order.orderNo}`);
    }
    await log(tx, actor, "item.ready", "OrderItem", itemId, item.nameSnapshot);
    return { orderReady };
  });
}

/** Flags an order that needs attention (allergy, remake...) or clears the flag. A reason is required to flag. */
export async function setFlag(orderId: string, flagged: boolean, reason: string, actor: string) {
  const why = reason.trim();
  if (flagged && (why.length < 3 || why.length > 80)) throw new KitchenError("INVALID");
  const o = await db.order.findUnique({ where: { id: orderId } });
  if (!o) throw new KitchenError("NOT_FOUND");
  if (o.status === "COMPLETED" || o.status === "CANCELLED") throw new KitchenError("BAD_STATE");
  await db.$transaction([
    db.order.update({ where: { id: orderId }, data: { flagged, flagReason: flagged ? why : null } }),
    db.activityLog.create({ data: { actor, action: flagged ? "order.flagged" : "order.unflagged", entity: "Order", entityId: orderId, detail: flagged ? why : undefined } }),
  ]);
}

/** Everything the customer's status page needs. */
export async function orderView(token: string) {
  return db.order.findUnique({ where: { token }, include: { items: { include: { menuItem: true }, orderBy: { id: "asc" } } } });
}

/**
 * Open orders for the kitchen screen, oldest first. With a station and/or category filter only the matching items are returned,
 * and orders without any matching item are left out.
 */
export async function kitchenOrders(filter: { stationId?: string | null; category?: string | null } = {}) {
  const orders = await db.order.findMany({
    where: { status: { in: ["PLACED", "ACCEPTED", "PREPARING", "READY"] } },
    include: { items: { include: { menuItem: { select: { category: true, nameEn: true, nameNl: true, nameFr: true } } }, orderBy: { id: "asc" } } },
    orderBy: [{ placedAt: "asc" }, { orderNo: "asc" }],
  });
  return orders
    .map((o) => ({ ...o, items: o.items.filter((it) => (!filter.stationId || it.stationId === filter.stationId) && (!filter.category || it.menuItem.category === filter.category)) }))
    .filter((o) => o.items.length > 0);
}

/** Dashboard numbers for the last 24 hours (preparation time, late orders, throughput) and the busiest hours of the last 7 days. */
export async function stats(now = new Date()) {
  const since = new Date(now.getTime() - 24 * 3_600_000);
  const week = new Date(now.getTime() - 7 * 86_400_000);
  const [recent, weekOrders, open] = await Promise.all([
    db.order.findMany({ where: { placedAt: { gte: since, lte: now }, status: { not: "CANCELLED" } }, select: { placedAt: true, startedAt: true, readyAt: true, completedAt: true, targetMinutes: true, status: true } }),
    db.order.findMany({ where: { placedAt: { gte: week, lte: now }, status: { not: "CANCELLED" } }, select: { placedAt: true } }),
    db.order.count({ where: { status: { in: ["PLACED", "ACCEPTED", "PREPARING", "READY"] } } }),
  ]);
  const prep = recent.filter((o) => o.startedAt && o.readyAt).map((o) => minutesBetween(o.startedAt!, o.readyAt!));
  const wait = recent.filter((o) => o.readyAt).map((o) => minutesBetween(o.placedAt, o.readyAt!));
  return {
    open,
    orders: recent.length,
    avgPrepMinutes: mean(prep),
    avgTotalMinutes: mean(wait),
    late: recent.filter((o) => wasLate(o, now)).length,
    perHour: throughput(recent.map((o) => o.completedAt).filter((d): d is Date => !!d), now),
    busiest: busiestHours(weekOrders.map((o) => o.placedAt), TZ),
  };
}

// ---- Menu, stations and targets (owner) ----

export async function createStation(name: string, actor: string) {
  const n = name.trim();
  if (n.length < 2 || n.length > 30) throw new KitchenError("INVALID");
  if (await db.station.findUnique({ where: { name: n } })) throw new KitchenError("DUPLICATE", n);
  return db.$transaction(async (tx) => {
    const s = await tx.station.create({ data: { name: n } });
    await log(tx, actor, "station.created", "Station", s.id, n);
    return s;
  });
}

export const itemInput = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(200).default(""),
  category: z.enum(["STARTER", "MAIN", "DESSERT", "DRINK"]),
  priceCents: z.number().int().min(0).max(100_000),
  prepMinutes: z.number().int().min(1).max(120),
  stationId: z.string().min(1),
});

export async function createMenuItem(raw: unknown, actor: string) {
  const p = itemInput.safeParse(raw);
  if (!p.success) throw new KitchenError("INVALID");
  const i = p.data;
  if (!(await db.station.findUnique({ where: { id: i.stationId } }))) throw new KitchenError("NOT_FOUND");
  const desc = i.description || i.name;
  return db.$transaction(async (tx) => {
    const m = await tx.menuItem.create({ data: { nameEn: i.name, nameNl: i.name, nameFr: i.name, descEn: desc, descNl: desc, descFr: desc, category: i.category, priceCents: i.priceCents, prepMinutes: i.prepMinutes, stationId: i.stationId, sortOrder: 99 } });
    await log(tx, actor, "menuitem.created", "MenuItem", m.id, i.name);
    return m;
  });
}

/** New prices and times apply to new orders only. */
export async function updateMenuItem(id: string, i: { priceCents: number; prepMinutes: number; active: boolean }, actor: string) {
  if (!Number.isInteger(i.priceCents) || i.priceCents < 0 || i.priceCents > 100_000 || !Number.isInteger(i.prepMinutes) || i.prepMinutes < 1 || i.prepMinutes > 120) throw new KitchenError("INVALID");
  if (!(await db.menuItem.findUnique({ where: { id } }))) throw new KitchenError("NOT_FOUND");
  await db.$transaction([db.menuItem.update({ where: { id }, data: i }), db.activityLog.create({ data: { actor, action: "menuitem.updated", entity: "MenuItem", entityId: id, detail: `price ${i.priceCents} prep ${i.prepMinutes}` } })]);
}

export async function createModifier(menuItemId: string, i: { name: string; extraCents: number }, actor: string) {
  const n = i.name.trim();
  if (n.length < 2 || n.length > 40 || !Number.isInteger(i.extraCents) || i.extraCents < 0 || i.extraCents > 5000) throw new KitchenError("INVALID");
  if (!(await db.menuItem.findUnique({ where: { id: menuItemId } }))) throw new KitchenError("NOT_FOUND");
  return db.$transaction(async (tx) => {
    const m = await tx.modifier.create({ data: { menuItemId, nameEn: n, nameNl: n, nameFr: n, extraCents: i.extraCents } });
    await log(tx, actor, "modifier.created", "Modifier", m.id, n);
    return m;
  });
}

export async function updateSettings(i: { baseMinutes: number; warnPct: number }, actor: string) {
  if (!Number.isInteger(i.baseMinutes) || i.baseMinutes < 0 || i.baseMinutes > 60 || !Number.isInteger(i.warnPct) || i.warnPct < 10 || i.warnPct > 100) throw new KitchenError("INVALID");
  await db.$transaction([db.setting.upsert({ where: { id: 1 }, update: i, create: { id: 1, ...i } }), db.activityLog.create({ data: { actor, action: "settings.updated", entity: "Setting", entityId: "1" } })]);
}
