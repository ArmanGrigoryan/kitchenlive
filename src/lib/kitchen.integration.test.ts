import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { priority } from "@/lib/rules";
import { KitchenError, accept, cancel, complete, createMenuItem, createModifier, createStation, kitchenOrders, markItemReady, orderView, placeOrder, setFlag, start, stats, updateMenuItem, updateSettings } from "@/lib/kitchen";

// All times are in 2040 ("now" is passed in), so these tests never touch the demo orders.
const T = new Date("2040-02-01T12:00:00Z");
const at = (min: number, base = T) => new Date(base.getTime() + min * 60_000);
const tag = `T${Date.now() % 100000}`;
const labelBase = `Test ${tag}`;
const stationIds: string[] = [];
const itemIds: string[] = [];
let grill = "", cold = "";
let burger = "", salad = "", soda = "";
let cheese = "", noOnion = "";
let original: Awaited<ReturnType<typeof db.setting.findUnique>> = null;

beforeAll(async () => {
  original = await db.setting.findUnique({ where: { id: 1 } });
  await updateSettings({ baseMinutes: 5, warnPct: 75 }, "test");
  grill = (await createStation(`Test grill ${tag}`, "test")).id;
  cold = (await createStation(`Test cold ${tag}`, "test")).id;
  stationIds.push(grill, cold);
  burger = (await createMenuItem({ name: `Test burger ${tag}`, category: "MAIN", priceCents: 1250, prepMinutes: 15, stationId: grill }, "test")).id;
  salad = (await createMenuItem({ name: `Test salad ${tag}`, category: "STARTER", priceCents: 850, prepMinutes: 5, stationId: cold }, "test")).id;
  soda = (await createMenuItem({ name: `Test soda ${tag}`, category: "DRINK", priceCents: 350, prepMinutes: 1, stationId: cold }, "test")).id;
  itemIds.push(burger, salad, soda);
  cheese = (await createModifier(burger, { name: "Extra cheese", extraCents: 100 }, "test")).id;
  noOnion = (await createModifier(burger, { name: "No onions", extraCents: 0 }, "test")).id;
});
afterAll(async () => {
  await db.order.deleteMany({ where: { label: { startsWith: labelBase } } });
  await db.menuItem.deleteMany({ where: { id: { in: itemIds } } });
  await db.station.deleteMany({ where: { id: { in: stationIds } } });
  await db.activityLog.deleteMany({ where: { actor: { in: ["test", "customer"] } } });
  if (original) await db.setting.update({ where: { id: 1 }, data: { baseMinutes: original.baseMinutes, warnPct: original.warnPct } });
  await db.$disconnect();
});

let n = 0;
const order = (lines: { menuItemId: string; quantity: number; modifierIds?: string[]; note?: string }[], now = T, over: Record<string, unknown> = {}) =>
  placeOrder({ type: "DINE_IN", label: `${labelBase} ${++n}`, lines, ...over }, now);
const items = (orderId: string) => db.orderItem.findMany({ where: { orderId }, orderBy: { id: "asc" } });

describe("placing orders", () => {
  it("prices come from the menu plus the chosen modifiers; the target is the longest item plus the base minutes", async () => {
    const o = await order([{ menuItemId: burger, quantity: 2, modifierIds: [cheese, noOnion], note: "well done" }, { menuItemId: salad, quantity: 1 }], T, { totalCents: 1, unitCents: 1 }); // client prices are ignored
    expect(o.totalCents).toBe(2 * 1350 + 850); // burger 12.50 + cheese 1.00 + no onions 0.00
    expect(o.targetMinutes).toBe(15 + 5);
    expect([o.status, o.type, o.flagged]).toEqual(["PLACED", "DINE_IN", false]);
    expect(o.placedAt.toISOString()).toBe(T.toISOString());
    const its = await items(o.id);
    expect(its.map((i) => [i.nameSnapshot.startsWith("Test burger"), i.quantity, i.unitCents, i.modifiers, i.status])).toEqual([[true, 2, 1350, "Extra cheese, No onions", "PENDING"], [false, 1, 850, "", "PENDING"]]);
    expect(its.every((i) => i.stationId === grill || i.stationId === cold)).toBe(true);
  });
  it("validates lines, quantities, label, menu items and modifiers", async () => {
    await expect(order([])).rejects.toMatchObject({ code: "EMPTY" });
    await expect(order([{ menuItemId: burger, quantity: 0 }])).rejects.toMatchObject({ code: "BAD_QTY" });
    await expect(order([{ menuItemId: burger, quantity: 21 }])).rejects.toMatchObject({ code: "BAD_QTY" });
    await expect(order([{ menuItemId: burger, quantity: 1.5 }])).rejects.toMatchObject({ code: "BAD_QTY" });
    await expect(placeOrder({ type: "DINE_IN", label: "  ", lines: [{ menuItemId: burger, quantity: 1 }] }, T)).rejects.toMatchObject({ code: "BAD_LABEL" });
    await expect(order([{ menuItemId: "nope", quantity: 1 }])).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(order([{ menuItemId: salad, quantity: 1, modifierIds: [cheese] }])).rejects.toMatchObject({ code: "NOT_FOUND" }); // a modifier of another item
    await expect(placeOrder({ type: "TAKEAWAY", label: "x", lines: [] }, T)).rejects.toMatchObject({ code: "INVALID" });
    await updateMenuItem(soda, { priceCents: 350, prepMinutes: 1, active: false }, "test");
    await expect(order([{ menuItemId: soda, quantity: 1 }])).rejects.toMatchObject({ code: "INACTIVE" });
    await updateMenuItem(soda, { priceCents: 350, prepMinutes: 1, active: true }, "test");
  });
});

describe("the kitchen workflow", () => {
  it("accept, start, mark items ready (the order becomes ready with the last item), complete; every time is persisted", async () => {
    const o = await order([{ menuItemId: burger, quantity: 1 }, { menuItemId: salad, quantity: 1 }]);
    await accept(o.id, "test", at(1));
    await start(o.id, "test", at(2));
    const [a, b] = await items(o.id);
    expect((await markItemReady(a.id, "test", at(8))).orderReady).toBe(false);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("PREPARING");
    expect((await markItemReady(b.id, "test", at(12))).orderReady).toBe(true);
    await complete(o.id, "test", at(14));
    const done = await db.order.findUniqueOrThrow({ where: { id: o.id } });
    expect([done.status, done.acceptedAt?.toISOString(), done.startedAt?.toISOString(), done.readyAt?.toISOString(), done.completedAt?.toISOString()]).toEqual(["COMPLETED", at(1).toISOString(), at(2).toISOString(), at(12).toISOString(), at(14).toISOString()]);
    expect((await items(o.id)).map((i) => i.readyAt?.toISOString())).toEqual([at(8).toISOString(), at(12).toISOString()]);
  });
  it("no skipping: items only while preparing, no complete before ready, no repeated steps", async () => {
    const o = await order([{ menuItemId: burger, quantity: 1 }]);
    const [it] = await items(o.id);
    await expect(start(o.id, "test")).rejects.toMatchObject({ code: "BAD_STATE" }); // not accepted yet
    await expect(markItemReady(it.id, "test")).rejects.toMatchObject({ code: "BAD_STATE" }); // placed
    await accept(o.id, "test", at(0));
    await expect(accept(o.id, "test")).rejects.toMatchObject({ code: "BAD_STATE" });
    await expect(markItemReady(it.id, "test")).rejects.toMatchObject({ code: "BAD_STATE" }); // accepted, not preparing
    await start(o.id, "test", at(1));
    await expect(complete(o.id, "test")).rejects.toMatchObject({ code: "BAD_STATE" });
    await markItemReady(it.id, "test", at(5));
    await expect(markItemReady(it.id, "test")).rejects.toMatchObject({ code: "BAD_STATE" }); // already ready
    await expect(markItemReady("nope", "test")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("two cooks finishing the last two items at once produce exactly one READY transition", async () => {
    const o = await order([{ menuItemId: burger, quantity: 1 }, { menuItemId: salad, quantity: 1 }]);
    await accept(o.id, "test", at(0));
    await start(o.id, "test", at(1));
    const [a, b] = await items(o.id);
    const results = await Promise.allSettled([markItemReady(a.id, "test", at(9)), markItemReady(b.id, "test", at(9))]);
    expect(results.every((r) => r.status === "fulfilled")).toBe(true);
    expect(results.filter((r) => r.status === "fulfilled" && (r as PromiseFulfilledResult<{ orderReady: boolean }>).value.orderReady)).toHaveLength(1);
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("READY");
  });
  it("5 simultaneous accepts: exactly one succeeds", async () => {
    const o = await order([{ menuItemId: salad, quantity: 1 }]);
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => accept(o.id, "test", at(0))));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason.code === "BAD_STATE")).toBe(true);
  });
  it("cancelling works until the order is ready", async () => {
    const a = await order([{ menuItemId: salad, quantity: 1 }]);
    await cancel(a.id, "test", at(3));
    expect((await db.order.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("CANCELLED");
    await expect(accept(a.id, "test")).rejects.toMatchObject({ code: "BAD_STATE" });
    const b = await order([{ menuItemId: salad, quantity: 1 }]);
    await accept(b.id, "test", at(0));
    await start(b.id, "test", at(1));
    await cancel(b.id, "test", at(2)); // still allowed while preparing
    const c = await order([{ menuItemId: salad, quantity: 1 }]);
    await accept(c.id, "test", at(0));
    await start(c.id, "test", at(1));
    await markItemReady((await items(c.id))[0].id, "test", at(3)); // the order is now ready
    await expect(cancel(c.id, "test")).rejects.toMatchObject({ code: "BAD_STATE" });
    await expect(cancel("nope", "test")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("a flag needs a reason, shows as the top priority and can be cleared; finished orders cannot be flagged", async () => {
    const o = await order([{ menuItemId: salad, quantity: 1 }]);
    await expect(setFlag(o.id, true, "", "test")).rejects.toMatchObject({ code: "INVALID" });
    await setFlag(o.id, true, "Nut allergy", "test");
    const flagged = await db.order.findUniqueOrThrow({ where: { id: o.id } });
    expect([flagged.flagged, flagged.flagReason]).toEqual([true, "Nut allergy"]);
    expect(priority(flagged, 75, at(1))).toBe("FLAGGED");
    await setFlag(o.id, false, "", "test");
    expect((await db.order.findUniqueOrThrow({ where: { id: o.id } })).flagReason).toBeNull();
    await cancel(o.id, "test");
    await expect(setFlag(o.id, true, "Too late", "test")).rejects.toMatchObject({ code: "BAD_STATE" });
  });
});

describe("kitchen screen data", () => {
  it("station and category filters keep only the matching items and drop orders without any", async () => {
    const mixed = await order([{ menuItemId: burger, quantity: 1 }, { menuItemId: salad, quantity: 1 }, { menuItemId: soda, quantity: 2 }]);
    const coldOnly = await order([{ menuItemId: salad, quantity: 1 }]);
    const mine = (os: Awaited<ReturnType<typeof kitchenOrders>>) => os.filter((o) => [mixed.id, coldOnly.id].includes(o.id));
    const all = mine(await kitchenOrders());
    expect(all.find((o) => o.id === mixed.id)?.items).toHaveLength(3);
    const grillView = mine(await kitchenOrders({ stationId: grill }));
    expect(grillView.map((o) => o.id)).toEqual([mixed.id]); // the cold-only order disappears
    expect(grillView[0].items.map((i) => i.stationId)).toEqual([grill]);
    const drinks = mine(await kitchenOrders({ category: "DRINK" }));
    expect(drinks.map((o) => o.id)).toEqual([mixed.id]);
    expect(drinks[0].items.map((i) => i.nameSnapshot.startsWith("Test soda"))).toEqual([true]);
    const coldStarters = mine(await kitchenOrders({ stationId: cold, category: "STARTER" }));
    expect(coldStarters.map((o) => o.id).sort()).toEqual([mixed.id, coldOnly.id].sort());
    // oldest first
    const ids = (await kitchenOrders()).map((o) => o.placedAt.getTime());
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
  });
  it("the customer view has the items and the status", async () => {
    const o = await order([{ menuItemId: burger, quantity: 1, modifierIds: [cheese] }]);
    const v = await orderView(o.token);
    expect([v?.status, v?.items[0].menuItem.id, v?.items[0].modifiers]).toEqual(["PLACED", burger, "Extra cheese"]);
    expect(await orderView("not-a-token")).toBeNull();
  });
});

describe("dashboard statistics", () => {
  it("preparation time, late orders, throughput and the busiest hours", async () => {
    const D = new Date("2040-03-01T12:00:00Z"); // used only by this test
    // A: placed 10:00, cooked 10:02 -> 10:10 (8 min), ready within the 20 minute target. B: ready after 27 minutes: late.
    const a = await order([{ menuItemId: burger, quantity: 1 }], at(-120, D));
    await accept(a.id, "test", at(-119, D));
    await start(a.id, "test", at(-118, D));
    await markItemReady((await items(a.id))[0].id, "test", at(-110, D));
    await complete(a.id, "test", at(-100, D)); // 12:00 - 100 min = 10:20
    const b = await order([{ menuItemId: burger, quantity: 1 }], at(-90, D));
    await accept(b.id, "test", at(-89, D));
    await start(b.id, "test", at(-88, D));
    await markItemReady((await items(b.id))[0].id, "test", at(-63, D)); // placed 10:30, ready 10:57: 27 min > 20
    await complete(b.id, "test", at(-30, D)); // 11:30 (inside the last hour)
    await order([{ menuItemId: salad, quantity: 1 }], at(-60, D)); // still waiting after 60 minutes: late and open
    const s = await stats(D);
    expect([s.orders, s.late]).toEqual([3, 2]);
    expect(s.avgPrepMinutes).toBe(16.5); // (8 + 25) / 2
    expect(s.avgTotalMinutes).toBe(18.5); // A: 10:00 -> 10:10 = 10 min; B: 10:30 -> 10:57 = 27 min
    expect(s.perHour).toBe(1);
    expect(s.busiest).toHaveLength(24);
    expect(s.busiest.reduce((x, h) => x + h.count, 0)).toBeGreaterThanOrEqual(3);
  });
});

describe("setup", () => {
  it("validates stations, menu items, modifiers and settings; targets use the base minutes", async () => {
    await expect(createStation("x", "test")).rejects.toMatchObject({ code: "INVALID" });
    await expect(createStation(`Test grill ${tag}`, "test")).rejects.toMatchObject({ code: "DUPLICATE" });
    await expect(createMenuItem({ name: "Bad price", category: "MAIN", priceCents: -1, prepMinutes: 5, stationId: grill }, "test")).rejects.toMatchObject({ code: "INVALID" });
    await expect(createMenuItem({ name: "No station", category: "MAIN", priceCents: 100, prepMinutes: 5, stationId: "nope" }, "test")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(createModifier(burger, { name: "x", extraCents: 0 }, "test")).rejects.toMatchObject({ code: "INVALID" });
    await expect(updateMenuItem(burger, { priceCents: 100, prepMinutes: 0, active: true }, "test")).rejects.toMatchObject({ code: "INVALID" });
    await expect(updateSettings({ baseMinutes: -1, warnPct: 75 }, "test")).rejects.toBeInstanceOf(KitchenError);
    await updateSettings({ baseMinutes: 10, warnPct: 75 }, "test");
    try {
      const o = await order([{ menuItemId: burger, quantity: 1 }]);
      expect(o.targetMinutes).toBe(25); // 15 + 10
    } finally {
      await updateSettings({ baseMinutes: 5, warnPct: 75 }, "test");
    }
    await updateMenuItem(burger, { priceCents: 1500, prepMinutes: 15, active: true }, "test");
    const before = await order([{ menuItemId: burger, quantity: 1 }]);
    expect(before.totalCents).toBe(1500); // new prices apply to new orders only
    await updateMenuItem(burger, { priceCents: 1250, prepMinutes: 15, active: true }, "test");
    expect((await db.order.findUniqueOrThrow({ where: { id: before.id } })).totalCents).toBe(1500);
  });
});
