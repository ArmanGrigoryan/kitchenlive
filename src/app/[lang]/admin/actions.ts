"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser, type Role } from "@/lib/session";
import { KitchenError, accept, cancel, complete, createMenuItem, createModifier, createStation, markItemReady, setFlag, start, updateMenuItem, updateSettings } from "@/lib/kitchen";

const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const num = (fd: FormData, k: string) => Number(fd.get(k));
const cents = (fd: FormData, k: string) => Math.round(Number(fd.get(k)) * 100);

/** Runs a service call; a KitchenError becomes a code in the URL so the page shows a translated message. `back` keeps the screen's filters. */
async function run(lang: string, path: string, back: string, roles: Role[] | undefined, fn: (actor: string) => Promise<unknown>) {
  const user = await requireUser(lang, roles);
  const sep = back.includes("?") ? "&" : "?";
  try {
    await fn(user.email);
  } catch (e) {
    if (e instanceof KitchenError) redirect(`/${lang}/admin${path}${back}${sep}err=${e.code}${e.detail ? `&sku=${encodeURIComponent(e.detail)}` : ""}`);
    throw e;
  }
  revalidatePath(`/${lang}`, "layout");
  redirect(`/${lang}/admin${path}${back}${sep}ok=1`);
}

// ---- Kitchen screen (the `back` argument is the screen's current filter, e.g. "?station=…") ----

export async function acceptAction(lang: string, back: string, orderId: string) {
  await run(lang, "/kitchen", back, undefined, (a) => accept(orderId, a));
}
export async function startAction(lang: string, back: string, orderId: string) {
  await run(lang, "/kitchen", back, undefined, (a) => start(orderId, a));
}
export async function itemReadyAction(lang: string, back: string, itemId: string) {
  await run(lang, "/kitchen", back, undefined, (a) => markItemReady(itemId, a));
}
export async function completeAction(lang: string, back: string, orderId: string) {
  await run(lang, "/kitchen", back, undefined, (a) => complete(orderId, a));
}
export async function cancelAction(lang: string, back: string, orderId: string) {
  await run(lang, "/kitchen", back, undefined, (a) => cancel(orderId, a));
}
export async function flagAction(lang: string, back: string, orderId: string, flagged: boolean, fd: FormData) {
  await run(lang, "/kitchen", back, undefined, (a) => setFlag(orderId, flagged, str(fd, "reason"), a));
}

// ---- Owner only ----

export async function createStationAction(lang: string, fd: FormData) {
  await run(lang, "/menu", "", ["OWNER"], (a) => createStation(str(fd, "name"), a));
}
export async function createItemAction(lang: string, fd: FormData) {
  await run(lang, "/menu", "", ["OWNER"], (a) => createMenuItem({ name: str(fd, "name"), description: str(fd, "description"), category: str(fd, "category"), priceCents: cents(fd, "price"), prepMinutes: num(fd, "prep"), stationId: str(fd, "station") }, a));
}
export async function updateItemAction(lang: string, id: string, fd: FormData) {
  await run(lang, "/menu", "", ["OWNER"], (a) => updateMenuItem(id, { priceCents: cents(fd, "price"), prepMinutes: num(fd, "prep"), active: fd.get("active") === "on" }, a));
}
export async function createModifierAction(lang: string, itemId: string, fd: FormData) {
  await run(lang, "/menu", "", ["OWNER"], (a) => createModifier(itemId, { name: str(fd, "name"), extraCents: cents(fd, "extra") }, a));
}
export async function targetsAction(lang: string, fd: FormData) {
  await run(lang, "/menu", "", ["OWNER"], (a) => updateSettings({ baseMinutes: num(fd, "base"), warnPct: num(fd, "warn") }, a));
}
