import type { MetadataRoute } from "next";
import { locales, siteUrl } from "@/lib/site";

// Only the menu page is public content. Order pages, the lookup page, admin and login are deliberately excluded.
export default function sitemap(): MetadataRoute.Sitemap {
  return locales.map((l) => ({
    url: `${siteUrl}/${l}`,
    changeFrequency: "weekly" as const,
    priority: 1,
    alternates: { languages: Object.fromEntries(locales.map((x) => [x, `${siteUrl}/${x}`])) },
  }));
}
