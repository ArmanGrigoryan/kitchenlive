import { describe, expect, it } from "vitest";
import { allItemsReady, busiestHours, canMarkItems, checkMove, checkOrder, elapsedSeconds, formatTimer, isOpen, lineCents, matchesStation, mean, minutesBetween, onKitchenScreen, orderTotal, priority, targetMinutes, throughput, unitPrice, validLabel, wasLate } from "./rules";

const t = (m: number) => new Date(Date.UTC(2030, 0, 1, 12, 0, 0) + m * 60_000);

describe("workflow", () => {
  it("placed, accepted, preparing, ready, completed", () => {
    expect(checkMove("PLACED", "ACCEPTED")).toBe("OK");
    expect(checkMove("ACCEPTED", "PREPARING")).toBe("OK");
    expect(checkMove("PREPARING", "READY")).toBe("OK");
    expect(checkMove("READY", "COMPLETED")).toBe("OK");
  });
  it("cancelling is possible until the order is ready", () => {
    for (const s of ["PLACED", "ACCEPTED", "PREPARING"] as const) expect(checkMove(s, "CANCELLED")).toBe("OK");
    expect(checkMove("READY", "CANCELLED")).toBe("BAD_TRANSITION");
  });
  it("no skipping and no going back", () => {
    expect(checkMove("PLACED", "PREPARING")).toBe("BAD_TRANSITION");
    expect(checkMove("PLACED", "READY")).toBe("BAD_TRANSITION");
    expect(checkMove("ACCEPTED", "READY")).toBe("BAD_TRANSITION");
    expect(checkMove("PREPARING", "ACCEPTED")).toBe("BAD_TRANSITION");
    expect(checkMove("COMPLETED", "READY")).toBe("BAD_TRANSITION");
    expect(checkMove("CANCELLED", "PLACED")).toBe("BAD_TRANSITION");
  });
  it("items can be marked ready only while preparing; the order is ready when all items are", () => {
    expect(canMarkItems("PREPARING")).toBe(true);
    expect(canMarkItems("ACCEPTED")).toBe(false);
    expect(canMarkItems("READY")).toBe(false);
    expect(allItemsReady([{ status: "READY" }, { status: "READY" }])).toBe(true);
    expect(allItemsReady([{ status: "READY" }, { status: "PENDING" }])).toBe(false);
    expect(allItemsReady([])).toBe(false);
    expect(isOpen("READY")).toBe(true);
    expect(isOpen("COMPLETED")).toBe(false);
    expect(onKitchenScreen("READY")).toBe(true);
    expect(onKitchenScreen("COMPLETED")).toBe(false);
  });
});

describe("prices and order limits", () => {
  it("unit price = menu price + modifiers; totals", () => {
    expect(unitPrice(1250, [100, 150])).toBe(1500);
    expect(unitPrice(1250, [])).toBe(1250);
    expect(lineCents({ quantity: 3, unitCents: 1500 })).toBe(4500);
    expect(orderTotal([{ quantity: 2, unitCents: 1250 }, { quantity: 1, unitCents: 450 }])).toBe(2950);
    expect(orderTotal([])).toBe(0);
  });
  it("1 to 30 lines, each 1 to 20 pieces", () => {
    expect(checkOrder([])).toBe("EMPTY");
    expect(checkOrder([{ quantity: 1 }, { quantity: 20 }])).toBe("OK");
    expect(checkOrder([{ quantity: 0 }])).toBe("BAD_QTY");
    expect(checkOrder([{ quantity: 21 }])).toBe("BAD_QTY");
    expect(checkOrder([{ quantity: 1.5 }])).toBe("BAD_QTY");
    expect(checkOrder(Array.from({ length: 31 }, () => ({ quantity: 1 })))).toBe("TOO_MANY_LINES");
    expect(validLabel("Table 4")).toBe(true);
    expect(validLabel("  ")).toBe(false);
    expect(validLabel("x".repeat(21))).toBe(false);
  });
});

describe("timers, targets and priority", () => {
  it("target = longest item + base minutes", () => {
    expect(targetMinutes([8, 15, 5], 5)).toBe(20);
    expect(targetMinutes([], 5)).toBe(5);
  });
  it("elapsed time comes from the stored timestamp", () => {
    expect(elapsedSeconds(t(0), t(5))).toBe(300);
    expect(elapsedSeconds(t(5), t(0))).toBe(0); // never negative
    expect(minutesBetween(t(0), t(7.5))).toBe(7.5);
  });
  it("timer text", () => {
    expect(formatTimer(0)).toBe("0:00");
    expect(formatTimer(65)).toBe("1:05");
    expect(formatTimer(605)).toBe("10:05");
    expect(formatTimer(3600)).toBe("1:00:00");
    expect(formatTimer(3725)).toBe("1:02:05");
    expect(formatTimer(-4)).toBe("0:00");
  });
  const base = { flagged: false, placedAt: t(0), readyAt: null as Date | null, targetMinutes: 20, status: "PREPARING" as const };
  it("normal, soon late (75% of the target), late (past the target)", () => {
    expect(priority(base, 75, t(14.9))).toBe("NORMAL");
    expect(priority(base, 75, t(15))).toBe("SOON");
    expect(priority(base, 75, t(20))).toBe("SOON");
    expect(priority(base, 75, t(20.1))).toBe("LATE");
  });
  it("a flag wins; finished and ready orders are not urgent", () => {
    expect(priority({ ...base, flagged: true }, 75, t(1))).toBe("FLAGGED");
    expect(priority({ ...base, status: "READY", readyAt: t(10) }, 75, t(60))).toBe("NORMAL");
    expect(priority({ ...base, status: "COMPLETED" }, 75, t(60))).toBe("NORMAL");
    expect(priority({ ...base, status: "CANCELLED" }, 75, t(60))).toBe("NORMAL");
  });
  it("was late: ready after the target, or still open past the target", () => {
    expect(wasLate({ ...base, status: "READY", readyAt: t(19) }, t(100))).toBe(false);
    expect(wasLate({ ...base, status: "READY", readyAt: t(21) }, t(100))).toBe(true);
    expect(wasLate(base, t(25))).toBe(true);
    expect(wasLate(base, t(10))).toBe(false);
    expect(wasLate({ ...base, status: "CANCELLED" }, t(100))).toBe(false);
  });
});

describe("statistics", () => {
  it("mean and throughput", () => {
    expect(mean([4, 6, 8])).toBe(6);
    expect(mean([])).toBe(0);
    expect(throughput([t(-5), t(-30), t(-59), t(-61)], t(0))).toBe(3);
    expect(throughput([], t(0))).toBe(0);
  });
  it("busiest hours in the venue's time zone", () => {
    // 12:00 UTC is 13:00 in Brussels in winter; 18:30 UTC is 19:30.
    const h = busiestHours([t(0), t(10), new Date("2030-01-01T18:30:00Z")], "Europe/Brussels");
    expect(h).toHaveLength(24);
    expect(h[13].count).toBe(2);
    expect(h[19].count).toBe(1);
    expect(h.reduce((s, x) => s + x.count, 0)).toBe(3);
  });
  it("station filter", () => {
    expect(matchesStation("grill", null)).toBe(true);
    expect(matchesStation("grill", "grill")).toBe(true);
    expect(matchesStation("fry", "grill")).toBe(false);
  });
});
