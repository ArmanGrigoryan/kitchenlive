import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { acceptAction, cancelAction, completeAction, flagAction, itemReadyAction, startAction } from "../actions";
import { AutoRefresh } from "@/components/AutoRefresh";
import { Flash } from "@/components/Flash";
import { Timer } from "@/components/Timer";
import { db } from "@/lib/db";
import { getSettings, kitchenOrders } from "@/lib/kitchen";
import { priority, type OrderStatus } from "@/lib/rules";
import { requireUser } from "@/lib/session";
import { pick } from "@/lib/site";

export const dynamic = "force-dynamic";

const nowMs = () => Date.now();

const CATS = ["STARTER", "MAIN", "DESSERT", "DRINK"] as const;
const tone = { FLAGGED: "border-purple-600 bg-purple-50", LATE: "border-red-600 bg-red-50", SOON: "border-amber-500 bg-amber-50", NORMAL: "border-line bg-white" } as const;
const badge = { FLAGGED: "bg-purple-700 text-white", LATE: "bg-red-700 text-white", SOON: "bg-amber-500 text-black", NORMAL: "bg-green-100 text-green-900" } as const;

export default async function KitchenScreen({ params, searchParams }: PageProps<"/[lang]/admin/kitchen">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  await requireUser(lang);
  const sp = await searchParams;
  const d = await getDictionary(lang);
  const t = d.admin.kitchen;
  const stations = await db.station.findMany({ where: { active: true }, orderBy: { name: "asc" } });
  const stationId = typeof sp.station === "string" && stations.some((s) => s.id === sp.station) ? sp.station : "";
  const category = CATS.find((c) => c === sp.category) ?? "";
  const [orders, settings] = await Promise.all([kitchenOrders({ stationId: stationId || null, category: category || null }), getSettings()]);
  const serverNow = nowMs();
  const stationName = new Map(stations.map((s) => [s.id, s.name]));
  const back = `?${new URLSearchParams({ ...(stationId ? { station: stationId } : {}), ...(category ? { category } : {}) }).toString()}`.replace(/\?$/, "");
  return (
    <div>
      <AutoRefresh seconds={4} />
      <h1 className="text-3xl font-bold">{t.title}</h1>
      <Flash sp={sp} errors={d.admin.errors} ok={t.done} />
      <form method="get" className="mt-4 flex flex-wrap items-end gap-3" aria-label={t.filter}>
        <div><label className="label" htmlFor="station">{t.station}</label>
          <select id="station" name="station" defaultValue={stationId} className="field"><option value="">{t.allStations}</option>{stations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
        <div><label className="label" htmlFor="category">{t.category}</label>
          <select id="category" name="category" defaultValue={category} className="field"><option value="">{t.allCategories}</option>{CATS.map((c) => <option key={c} value={c}>{d.admin.menu.categories[c]}</option>)}</select></div>
        <button className="btn btn-ghost">{t.filter}</button>
      </form>

      {orders.length === 0 ? <p className="mt-6 text-lg text-muted" data-testid="kitchen-empty">{t.empty}</p> : (
        <ul className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3" data-testid="kitchen">
          {orders.map((o) => {
            const pr = priority({ flagged: o.flagged, placedAt: o.placedAt, readyAt: o.readyAt, targetMinutes: o.targetMinutes, status: o.status as OrderStatus }, settings.warnPct, new Date(serverNow));
            return (
              <li key={o.id} className={`rounded-lg border-4 p-4 ${tone[pr]}`} data-testid="order-card" data-order={o.orderNo} data-status={o.status} data-priority={pr}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-display text-3xl font-bold">#{o.orderNo}</p>
                    <p className="font-semibold">{o.label} · {t.types[o.type]}</p>
                  </div>
                  <div className="text-right">
                    <span className={`rounded px-2 py-0.5 text-sm font-bold ${badge[pr]}`} data-testid="priority">{t.priority[pr]}</span>
                    <p className="mt-1 text-xl"><span className="sr-only">{t.elapsed}: </span><Timer since={o.placedAt.toISOString()} serverNow={serverNow} targetSeconds={o.targetMinutes * 60} /></p>
                    <p className="text-xs text-muted">{t.target.replace("{m}", String(o.targetMinutes))}</p>
                  </div>
                </div>
                <p className="mt-1 text-sm font-semibold" data-testid="order-status">{d.order.steps[o.status]}</p>
                {o.flagged && <p className="mt-1 rounded bg-purple-700 px-2 py-1 text-sm font-semibold text-white" data-testid="flag-reason">⚑ {o.flagReason}</p>}
                <ul className="mt-3 grid gap-2">
                  {o.items.map((it) => (
                    <li key={it.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line bg-white p-2" data-testid="kitchen-item" data-status={it.status}>
                      <div>
                        <p className="font-semibold">{t.pieces}{it.quantity} {pick(it.menuItem, "name", lang)} <span className="rounded bg-stone-200 px-1 text-xs font-normal">{stationName.get(it.stationId)}</span></p>
                        {it.modifiers && <p className="text-sm text-brass">{it.modifiers}</p>}
                        {it.note && <p className="text-sm italic">{t.note}: {it.note}</p>}
                      </div>
                      {it.status === "READY" ? <span className="font-semibold text-ok">✓ {t.readyItem}</span> : o.status === "PREPARING" ? (
                        <form action={itemReadyAction.bind(null, lang, back, it.id)}><button className="btn" data-testid="item-ready">{t.ready}</button></form>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex flex-wrap items-end gap-2">
                  {o.status === "PLACED" && <form action={acceptAction.bind(null, lang, back, o.id)}><button className="btn" data-testid="accept">{t.accept}</button></form>}
                  {o.status === "ACCEPTED" && <form action={startAction.bind(null, lang, back, o.id)}><button className="btn" data-testid="start">{t.start}</button></form>}
                  {o.status === "READY" && <><p className="w-full text-sm font-semibold">{t.waitingToCollect}</p><form action={completeAction.bind(null, lang, back, o.id)}><button className="btn" data-testid="complete">{t.complete}</button></form></>}
                  {o.status !== "READY" && <form action={cancelAction.bind(null, lang, back, o.id)}><button className="btn btn-ghost" data-testid="cancel">{t.cancel}</button></form>}
                </div>
                <div className="mt-3">
                  {o.flagged ? (
                    <form action={flagAction.bind(null, lang, back, o.id, false)}><button className="underline" data-testid="unflag">{t.unflag}</button></form>
                  ) : (
                    <form action={flagAction.bind(null, lang, back, o.id, true)} className="flex flex-wrap items-end gap-2" aria-label={`${t.flag} #${o.orderNo}`}>
                      <div><label className="label" htmlFor={`fr-${o.id}`}>{t.reason}</label><input id={`fr-${o.id}`} name="reason" className="field w-48" required minLength={3} maxLength={80} /></div>
                      <button className="btn btn-ghost" data-testid="flag">{t.flag}</button>
                    </form>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
