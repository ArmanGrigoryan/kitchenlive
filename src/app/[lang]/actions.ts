"use server";

import { redirect } from "next/navigation";
import { KitchenError, placeOrder } from "@/lib/kitchen";

export type PlaceState = { error?: string } | null;

export async function placeAction(lang: string, _prev: PlaceState, fd: FormData): Promise<PlaceState> {
  const l = lang === "nl" || lang === "fr" ? lang : "en";
  let lines: unknown;
  try {
    lines = JSON.parse(String(fd.get("payload") ?? "[]"));
  } catch {
    return { error: "INVALID" };
  }
  let token: string;
  try {
    const o = await placeOrder({ type: String(fd.get("type")) === "PICKUP" ? "PICKUP" : "DINE_IN", label: String(fd.get("label") ?? ""), lines, locale: l });
    token = o.token;
  } catch (e) {
    if (e instanceof KitchenError) return { error: e.code };
    throw e;
  }
  redirect(`/${l}/order/${token}?new=1`);
}
