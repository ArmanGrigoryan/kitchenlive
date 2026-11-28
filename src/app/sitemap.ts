import type { MetadataRoute } from "next";
import { locales, siteUrl } from "@/lib/site";

// Only the kiosk page is public content. Tickets, the live display, admin and login are deliberately excluded.
export default function sitemap(): MetadataRoute.Sitemap {
  return locales.map((l) => ({
    url: `${siteUrl}/${l}`,
    changeFrequency: "monthly" as const,
    priority: 1,
    alternates: { languages: Object.fromEntries(locales.map((x) => [x, `${siteUrl}/${x}`])) },
  }));
}
