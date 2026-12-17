import type { MetadataRoute } from "next";
import { getArticles, getJobs } from "@/lib/api";

const BASE = "https://sanfreightnew.vercel.app";

// Canonical public paths only: no /en/ prefix, jobs under /career/<slug>,
// articles under /news/<slug>. Unpublished/inactive CMS items are not
// returned by the public API, so they never enter the sitemap.
const STATIC_PATHS = [
  "/",
  "/about",
  "/our-story",
  "/team",
  "/esg",
  "/legal-en",
  "/logistics-platform",
  "/air-freight",
  "/customs-clearance",
  "/warehousing-logistics",
  "/specialized-logistics",
  "/news",
  "/career",
];

export const revalidate = 60;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [articles, jobs] = await Promise.all([getArticles(), getJobs()]);
  return [
    ...STATIC_PATHS.map((path) => ({
      url: `${BASE}${path}`,
      changeFrequency: "weekly" as const,
      priority: path === "/" ? 1 : 0.8,
    })),
    ...articles.map((a) => ({
      url: `${BASE}/news/${encodeURIComponent(a.slug)}`,
      lastModified: a.updated_at || a.published_at || undefined,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    ...jobs.map((j) => ({
      url: `${BASE}/career/${encodeURIComponent(j.slug)}`,
      lastModified: j.updated_at || undefined,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
  ];
}
