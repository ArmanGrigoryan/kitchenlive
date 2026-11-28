import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { db } from "@/lib/db";
import { TZ } from "@/lib/kitchen";
import { wasLate } from "@/lib/rules";
import { requireUser } from "@/lib/session";
import { formatPrice } from "@/lib/site";

export const dynamic = "force-dynamic";

const STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "READY", "COMPLETED", "CANCELLED"] as const;

export default async function Orders({ params, searchParams }: PageProps<"/[lang]/admin/orders">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  await requireUser(lang);
  const sp = await searchParams;
  const status = STATUSES.find((s) => s === sp.status);
  const d = await getDictionary(lang);
  const t = d.admin.orders;
  const rows = await db.order.findMany({ where: status ? { status } : {}, include: { items: { select: { quantity: true, nameSnapshot: true } } }, orderBy: { placedAt: "desc" }, take: 100 });
  const now = new Date();
  const fmt = (x: Date | null) => (x ? new Intl.DateTimeFormat("en-GB", { dateStyle: "short", timeStyle: "medium", timeZone: TZ }).format(x) : "—");
  return (
    <div>
      <h1 className="text-3xl font-bold">{t.title}</h1>
      <form method="get" className="mt-4 flex flex-wrap items-end gap-3">
        <div><label className="label" htmlFor="status">{t.status}</label>
          <select id="status" name="status" defaultValue={status ?? ""} className="field"><option value="">{t.all}</option>{STATUSES.map((s) => <option key={s} value={s}>{d.order.steps[s]}</option>)}</select></div>
        <button className="btn btn-ghost">{t.filter}</button>
      </form>
      {rows.length === 0 ? <p className="mt-6 text-muted">{t.empty}</p> : (
        <div className="card mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid="orders">
            <caption className="sr-only">{t.title}</caption>
            <thead><tr className="border-b border-line"><th className="py-2">{t.no}</th><th>{t.label}</th><th>{t.status}</th><th>{t.placed}</th><th>{t.accepted}</th><th>{t.started}</th><th>{t.ready}</th><th>{t.completed}</th><th className="text-right">{t.total}</th></tr></thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id} className="border-b border-line align-top" data-testid="order-row" data-order={o.orderNo}>
                  <td className="py-2 font-mono font-semibold">#{o.orderNo}</td>
                  <td>{o.label}<br /><span className="text-xs text-muted">{o.items.map((i) => `${i.quantity}× ${i.nameSnapshot}`).join(", ")}</span>{o.flagged && <span className="block text-xs font-semibold text-purple-700">⚑ {o.flagReason}</span>}</td>
                  <td>{d.order.steps[o.status]}{wasLate(o, now) && <span className="ml-1 rounded bg-danger px-1 text-xs text-white">{t.late}</span>}</td>
                  <td className="font-mono text-xs">{fmt(o.placedAt)}</td><td className="font-mono text-xs">{fmt(o.acceptedAt)}</td><td className="font-mono text-xs">{fmt(o.startedAt)}</td><td className="font-mono text-xs">{fmt(o.readyAt)}</td><td className="font-mono text-xs">{fmt(o.completedAt)}</td>
                  <td className="text-right">{formatPrice(o.totalCents, lang)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
