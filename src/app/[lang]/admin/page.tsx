import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "../dictionaries";
import { AutoRefresh } from "@/components/AutoRefresh";
import { stats } from "@/lib/kitchen";
import { requireUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function Dashboard({ params, searchParams }: PageProps<"/[lang]/admin">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  await requireUser(lang);
  const sp = await searchParams;
  const d = await getDictionary(lang);
  const t = d.admin.dashboard;
  const s = await stats();
  const cards: [string, string, string][] = [
    [t.open, String(s.open), "stat-open"],
    [t.orders, String(s.orders), "stat-orders"],
    [t.avgPrep, String(s.avgPrepMinutes), "stat-prep"],
    [t.avgTotal, String(s.avgTotalMinutes), "stat-total"],
    [t.late, String(s.late), "stat-late"],
    [t.perHour, String(s.perHour), "stat-perhour"],
  ];
  const max = Math.max(1, ...s.busiest.map((h) => h.count));
  return (
    <div>
      <AutoRefresh seconds={10} />
      <h1 className="text-3xl font-bold">{t.title} <span className="text-lg font-normal text-muted">· {t.subtitle}</span></h1>
      {sp.forbidden && <p className="err mt-3" role="alert">{d.admin.forbidden}</p>}
      <dl className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map(([label, value, id]) => (
          <div key={id} className="card"><dt className="text-sm text-muted">{label}</dt><dd className="mt-1 text-3xl font-bold" data-testid={id}>{value}</dd></div>
        ))}
      </dl>
      <h2 className="mt-8 text-xl font-bold">{t.busiest}</h2>
      <div className="card mt-2 overflow-x-auto">
        <table className="w-full text-left text-sm" data-testid="busiest">
          <caption className="sr-only">{t.busiest}</caption>
          <thead><tr className="border-b border-line"><th className="py-2">{t.hour}</th><th>{t.count}</th><th className="w-1/2"> </th></tr></thead>
          <tbody>
            {s.busiest.filter((h) => h.count > 0).map((h) => (
              <tr key={h.hour} className="border-b border-line" data-testid="busy-row"><th scope="row" className="py-1 font-normal">{String(h.hour).padStart(2, "0")}:00</th><td>{h.count}</td><td><div className="h-3 rounded bg-brass" style={{ width: `${Math.round((h.count / max) * 100)}%` }} role="img" aria-label={`${h.count}`} /></td></tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
