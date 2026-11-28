import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { createItemAction, createModifierAction, createStationAction, targetsAction, updateItemAction } from "../actions";
import { Flash } from "@/components/Flash";
import { db } from "@/lib/db";
import { getSettings } from "@/lib/kitchen";
import { requireUser } from "@/lib/session";
import { formatPrice, pick } from "@/lib/site";

export const dynamic = "force-dynamic";

const CATS = ["STARTER", "MAIN", "DESSERT", "DRINK"] as const;

export default async function MenuAdmin({ params, searchParams }: PageProps<"/[lang]/admin/menu">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  await requireUser(lang, ["OWNER"]);
  const sp = await searchParams;
  const d = await getDictionary(lang);
  const t = d.admin.menu;
  const [stations, items, settings] = await Promise.all([
    db.station.findMany({ orderBy: { name: "asc" } }),
    db.menuItem.findMany({ include: { station: true, modifiers: true }, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }] }),
    getSettings(),
  ]);
  return (
    <div>
      <h1 className="text-3xl font-bold">{t.title}</h1>
      <Flash sp={sp} errors={d.admin.errors} ok={d.admin.kitchen.done} />

      <h2 className="mt-6 text-xl font-bold">{t.stations}</h2>
      <ul className="mt-2 flex flex-wrap gap-2">{stations.map((s) => <li key={s.id} className="rounded border border-line bg-white px-3 py-1" data-testid={`station-${s.name}`}>{s.name}</li>)}</ul>
      <form action={createStationAction.bind(null, lang)} className="card mt-3 flex flex-wrap items-end gap-3" aria-label={t.addStation}>
        <div><label className="label" htmlFor="st-name">{t.name}</label><input id="st-name" name="name" className="field w-48" required minLength={2} maxLength={30} /></div>
        <button className="btn btn-ghost" data-testid="btn-add-station">{t.addStation}</button>
      </form>

      <h2 className="mt-10 text-xl font-bold">{t.targets}</h2>
      <form action={targetsAction.bind(null, lang)} className="card mt-2 flex flex-wrap items-end gap-3" aria-label={t.targets}>
        <div><label className="label" htmlFor="tg-base">{t.baseMinutes}</label><input id="tg-base" name="base" type="number" min={0} max={60} defaultValue={settings.baseMinutes} className="field w-28" /></div>
        <div><label className="label" htmlFor="tg-warn">{t.warnPct}</label><input id="tg-warn" name="warn" type="number" min={10} max={100} defaultValue={settings.warnPct} className="field w-28" /></div>
        <button className="btn btn-ghost" data-testid="btn-save-targets">{t.saveTargets}</button>
      </form>

      <h2 className="mt-10 text-xl font-bold">{t.items}</h2>
      <p className="text-xs text-muted">{t.priceNote}</p>
      <ul className="mt-2 grid gap-3">
        {items.map((m) => (
          <li key={m.id} className="card" data-testid={`item-${m.nameEn}`}>
            <strong>{pick(m, "name", lang)}</strong> <span className="text-sm text-muted">· {t.categories[m.category]} · {m.station.name} · {formatPrice(m.priceCents, lang)}</span>
            <form action={updateItemAction.bind(null, lang, m.id)} className="mt-2 flex flex-wrap items-end gap-3">
              <div><label className="label" htmlFor={`p-${m.id}`}>{t.price}</label><input id={`p-${m.id}`} name="price" type="number" step="0.01" min="0" defaultValue={(m.priceCents / 100).toFixed(2)} className="field w-28" /></div>
              <div><label className="label" htmlFor={`pr-${m.id}`}>{t.prep}</label><input id={`pr-${m.id}`} name="prep" type="number" min={1} max={120} defaultValue={m.prepMinutes} className="field w-28" /></div>
              <label className="flex min-h-11 items-center gap-2"><input type="checkbox" name="active" defaultChecked={m.active} /> {t.active}</label>
              <button className="btn btn-ghost">{t.save}</button>
            </form>
            <p className="mt-2 text-sm text-muted">{t.modifiers}: {m.modifiers.map((x) => `${pick(x, "name", lang)}${x.extraCents ? ` (+${formatPrice(x.extraCents, lang)})` : ""}`).join(", ") || "—"}</p>
            <form action={createModifierAction.bind(null, lang, m.id)} className="mt-1 flex flex-wrap items-end gap-2" aria-label={`${t.addModifier} ${m.nameEn}`}>
              <div><label className="label" htmlFor={`mn-${m.id}`}>{t.name}</label><input id={`mn-${m.id}`} name="name" className="field w-44" required minLength={2} maxLength={40} /></div>
              <div><label className="label" htmlFor={`me-${m.id}`}>{t.extra}</label><input id={`me-${m.id}`} name="extra" type="number" step="0.01" min="0" defaultValue="0" className="field w-28" /></div>
              <button className="btn btn-ghost">{t.addModifier}</button>
            </form>
          </li>
        ))}
      </ul>
      <form action={createItemAction.bind(null, lang)} className="card mt-3 grid gap-3 md:grid-cols-3" aria-label={t.addItem}>
        <h3 className="text-lg font-bold md:col-span-3">{t.addItem}</h3>
        <div><label className="label" htmlFor="ni-name">{t.name}</label><input id="ni-name" name="name" className="field" required minLength={2} maxLength={60} /></div>
        <div><label className="label" htmlFor="ni-cat">{t.category}</label><select id="ni-cat" name="category" className="field">{CATS.map((c) => <option key={c} value={c}>{t.categories[c]}</option>)}</select></div>
        <div><label className="label" htmlFor="ni-st">{t.station}</label><select id="ni-st" name="station" className="field">{stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div><label className="label" htmlFor="ni-price">{t.price}</label><input id="ni-price" name="price" type="number" step="0.01" min="0" className="field" required /></div>
        <div><label className="label" htmlFor="ni-prep">{t.prep}</label><input id="ni-prep" name="prep" type="number" min={1} max={120} defaultValue={8} className="field" required /></div>
        <div className="md:col-span-3"><label className="label" htmlFor="ni-desc">{t.description}</label><input id="ni-desc" name="description" className="field" maxLength={200} /></div>
        <div><button className="btn" data-testid="btn-create-item">{t.create}</button></div>
      </form>
    </div>
  );
}
