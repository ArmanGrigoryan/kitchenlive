import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getDictionary, hasLocale } from "./dictionaries";
import { OrderBuilder } from "./OrderBuilder";
import { db } from "@/lib/db";
import { alternates, pick } from "@/lib/site";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: PageProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const d = await getDictionary(lang);
  return { title: d.meta.menuTitle, description: d.meta.menuDesc, alternates: alternates(lang) };
}

export default async function Home({ params }: PageProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const d = await getDictionary(lang);
  const items = await db.menuItem.findMany({ where: { active: true, station: { active: true } }, include: { modifiers: { where: { active: true } } }, orderBy: [{ sortOrder: "asc" }, { nameEn: "asc" }] });
  const ld = { "@context": "https://schema.org", "@type": "Restaurant", name: "KitchenLive Demo", description: d.meta.menuDesc };
  return (
    <div className="mx-auto max-w-6xl px-4 py-12">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(ld) }} />
      <h1 className="text-4xl font-bold">{d.menu.title}</h1>
      <p className="mt-2 mb-8 text-muted">{d.menu.lead}</p>
      <OrderBuilder
        lang={lang} d={d.menu as never}
        items={items.map((i) => ({ id: i.id, name: pick(i, "name", lang), desc: pick(i, "desc", lang), priceCents: i.priceCents, prep: i.prepMinutes, category: i.category, mods: i.modifiers.map((m) => ({ id: m.id, name: pick(m, "name", lang), extraCents: m.extraCents })) }))}
      />
    </div>
  );
}
