"use client";

import { useActionState, useState } from "react";
import { orderTotal, unitPrice } from "@/lib/rules";
import { formatPrice, type Lang } from "@/lib/site";
import { placeAction, type PlaceState } from "./actions";

type Mod = { id: string; name: string; extraCents: number };
type Item = { id: string; name: string; desc: string; priceCents: number; prep: number; category: string; mods: Mod[] };
type Dict = Record<string, string> & { categories: Record<string, string>; errors: Record<string, string> };
type Cart = { key: string; item: Item; modIds: string[]; note: string; qty: number };

export function OrderBuilder({ lang, d, items }: { lang: Lang; d: Dict; items: Item[] }) {
  const [state, action, pending] = useActionState<PlaceState, FormData>(placeAction.bind(null, lang), null);
  const [cart, setCart] = useState<Cart[]>([]);
  const [picked, setPicked] = useState<Record<string, string[]>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [type, setType] = useState<"DINE_IN" | "PICKUP">("DINE_IN");
  const money = (c: number) => formatPrice(c, lang);
  const unit = (c: Cart) => unitPrice(c.item.priceCents, c.item.mods.filter((m) => c.modIds.includes(m.id)).map((m) => m.extraCents));
  const total = orderTotal(cart.map((c) => ({ quantity: c.qty, unitCents: unit(c) })));
  const payload = JSON.stringify(cart.map((c) => ({ menuItemId: c.item.id, quantity: c.qty, modifierIds: c.modIds, note: c.note || undefined })));
  const msg = state?.error ? (d.errors[state.error] ?? d.errors.generic) : null;

  const add = (item: Item) => {
    const modIds = [...(picked[item.id] ?? [])].sort();
    const note = (notes[item.id] ?? "").trim();
    const key = `${item.id}|${modIds.join(",")}|${note}`;
    setCart((cs) => (cs.some((c) => c.key === key) ? cs.map((c) => (c.key === key ? { ...c, qty: Math.min(20, c.qty + 1) } : c)) : [...cs, { key, item, modIds, note, qty: 1 }]));
  };
  const cats = ["STARTER", "MAIN", "DESSERT", "DRINK"];
  return (
    <div className="grid gap-8 lg:grid-cols-[1fr_340px]">
      <div>
        {cats.map((cat) => {
          const list = items.filter((i) => i.category === cat);
          if (list.length === 0) return null;
          return (
            <section key={cat} className="mb-8" aria-label={d.categories[cat]}>
              <h2 className="text-2xl font-bold">{d.categories[cat]}</h2>
              <ul className="mt-3 grid gap-3">
                {list.map((i) => (
                  <li key={i.id} className="card" data-testid={`menu-${i.id}`}>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-lg font-bold">{i.name}</h3>
                      <span className="font-semibold">{money(i.priceCents)}</span>
                    </div>
                    <p className="text-sm text-muted">{i.desc} · {d.prep.replace("{m}", String(i.prep))}</p>
                    {i.mods.length > 0 && (
                      <fieldset className="mt-2"><legend className="text-sm font-semibold">{d.options}</legend>
                        <div className="flex flex-wrap gap-3">
                          {i.mods.map((m) => (
                            <label key={m.id} className="flex min-h-11 items-center gap-2 text-sm">
                              <input type="checkbox" checked={(picked[i.id] ?? []).includes(m.id)} onChange={(e) => setPicked((p) => ({ ...p, [i.id]: e.target.checked ? [...(p[i.id] ?? []), m.id] : (p[i.id] ?? []).filter((x) => x !== m.id) }))} />
                              {m.name}{m.extraCents > 0 ? ` +${money(m.extraCents)}` : ""}
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    )}
                    <div className="mt-2 flex flex-wrap items-end gap-3">
                      <div className="grow"><label className="label" htmlFor={`note-${i.id}`}>{d.note}</label><input id={`note-${i.id}`} className="field" maxLength={120} value={notes[i.id] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [i.id]: e.target.value }))} /></div>
                      <button type="button" className="btn" onClick={() => add(i)} data-testid={`add-${i.id}`}>{d.add}</button>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>

      <aside>
        <form action={action} className="card sticky top-4 grid gap-4" aria-label={d.cart}>
          <h2 className="text-xl font-bold">{d.cart}</h2>
          {cart.length === 0 ? <p className="text-muted" data-testid="cart-empty">{d.empty}</p> : (
            <ul className="grid gap-2" data-testid="cart">
              {cart.map((c) => (
                <li key={c.key} className="rounded border border-line bg-white p-2 text-sm" data-testid="cart-line">
                  <div className="flex justify-between gap-2"><strong>{c.item.name}</strong><span>{money(unit(c) * c.qty)}</span></div>
                  {c.modIds.length > 0 && <p className="text-muted">{c.item.mods.filter((m) => c.modIds.includes(m.id)).map((m) => m.name).join(", ")}</p>}
                  {c.note && <p className="text-muted">“{c.note}”</p>}
                  <div className="mt-1 flex items-center gap-2">
                    <button type="button" aria-label="−" className="btn btn-ghost !min-h-8 !min-w-8 !px-2" onClick={() => setCart((cs) => cs.flatMap((x) => (x.key !== c.key ? [x] : x.qty > 1 ? [{ ...x, qty: x.qty - 1 }] : [])))}>−</button>
                    <span data-testid="line-qty" className="min-w-6 text-center">{c.qty}</span>
                    <button type="button" aria-label="+" className="btn btn-ghost !min-h-8 !min-w-8 !px-2" onClick={() => setCart((cs) => cs.map((x) => (x.key === c.key ? { ...x, qty: Math.min(20, x.qty + 1) } : x)))}>+</button>
                    <button type="button" className="ml-auto underline" onClick={() => setCart((cs) => cs.filter((x) => x.key !== c.key))}>{d.remove}</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <fieldset>
            <legend className="label">{d.type}</legend>
            <label className="flex min-h-11 items-center gap-2"><input type="radio" name="type" value="DINE_IN" checked={type === "DINE_IN"} onChange={() => setType("DINE_IN")} /> {d.dineIn}</label>
            <label className="flex min-h-11 items-center gap-2"><input type="radio" name="type" value="PICKUP" checked={type === "PICKUP"} onChange={() => setType("PICKUP")} /> {d.pickup}</label>
          </fieldset>
          <div><label className="label" htmlFor="label">{type === "DINE_IN" ? d.labelDineIn : d.labelPickup}</label><input id="label" name="label" className="field" required maxLength={20} /></div>
          <input type="hidden" name="payload" value={payload} />
          <p className="text-lg font-bold">{d.total}: <span data-testid="cart-total">{money(total)}</span></p>
          {msg && <p className="err" role="alert" data-testid="place-error">{msg}</p>}
          <p className="text-xs text-muted">{d.demoNote}</p>
          <button className="btn" disabled={pending || cart.length === 0} data-testid="place">{pending ? d.placing : d.place}</button>
        </form>
      </aside>
    </div>
  );
}
