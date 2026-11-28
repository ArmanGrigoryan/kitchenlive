import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../../dictionaries";
import { AutoRefresh } from "@/components/AutoRefresh";
import { orderView, TZ } from "@/lib/kitchen";
import { formatPrice, pick } from "@/lib/site";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "READY", "COMPLETED"] as const;

export default async function OrderPage({ params, searchParams }: PageProps<"/[lang]/order/[token]">) {
  const { lang, token } = await params;
  if (!hasLocale(lang)) notFound();
  const sp = await searchParams;
  const d = await getDictionary(lang);
  const t = d.order;
  const o = await orderView(token);
  if (!o) notFound();
  const idx = STEPS.indexOf(o.status as (typeof STEPS)[number]);
  const time = new Intl.DateTimeFormat(`${lang}-BE`, { timeStyle: "short", timeZone: TZ }).format(o.placedAt);
  return (
    <div className="mx-auto max-w-xl px-4 py-12">
      <AutoRefresh seconds={3} />
      <h1 className="text-4xl font-bold">{t.title}</h1>
      {sp.new && <p className="mt-3 text-lg text-ok" role="status">{t.thanks}</p>}
      <div className="card mt-6 grid gap-1">
        <p><strong>{t.no} #{o.orderNo}</strong> · {t.for}: {o.label} · {t.placed.replace("{time}", time)}</p>
        <p>{t.status}: <span className="font-semibold" data-testid="order-status">{t.steps[o.status]}</span></p>
        <p className="text-sm text-muted">{t.target.replace("{m}", String(o.targetMinutes))}</p>
      </div>
      {o.status === "READY" && <p className="mt-4 rounded bg-brass p-4 text-xl font-bold text-white" role="alert" data-testid="order-ready">{t.ready}</p>}
      {o.status === "CANCELLED" ? <p className="mt-4 font-semibold text-danger">{t.cancelled}</p> : (
        <ol className="mt-6 grid gap-2" data-testid="steps">
          {STEPS.map((s, i) => (
            <li key={s} className={`flex items-center gap-3 rounded border px-3 py-2 ${i === idx ? "border-brass bg-white font-bold" : "border-line"} ${i > idx ? "text-muted" : ""}`} data-state={i < idx ? "done" : i === idx ? "current" : "todo"} aria-current={i === idx ? "step" : undefined}>
              <span aria-hidden>{i < idx ? "✓" : i === idx ? "●" : "○"}</span>{t.steps[s]}
            </li>
          ))}
        </ol>
      )}
      <h2 className="mt-8 text-xl font-bold">{t.items}</h2>
      <ul className="card mt-2 grid gap-2">
        {o.items.map((it) => (
          <li key={it.id} className="flex flex-wrap justify-between gap-2 text-sm" data-testid="order-item">
            <span>{it.quantity} × {pick(it.menuItem, "name", lang)}{it.modifiers ? ` (${it.modifiers})` : ""}{it.note ? ` “${it.note}”` : ""}</span>
            <span className={it.status === "READY" ? "font-semibold text-ok" : "text-muted"}>{it.status === "READY" ? `✓ ${t.itemReady}` : ""}</span>
          </li>
        ))}
        <li className="flex justify-between border-t border-line pt-2 font-bold"><span>{t.total}</span><span data-testid="order-total">{formatPrice(o.totalCents, lang)}</span></li>
      </ul>
      <p className="mt-6 text-sm text-muted">{t.keep} <span className="break-all font-mono">/{lang}/order/{token}</span></p>
      <p className="mt-1 text-sm text-muted">{t.demoNote}</p>
    </div>
  );
}
