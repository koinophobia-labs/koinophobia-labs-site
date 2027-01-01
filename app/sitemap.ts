import type { MetadataRoute } from "next";
import { logEntries } from "@/lib/dev/log";
import { cities, IDEAS_LAST_MODIFIED, IDEAS_PATH } from "@/lib/its-a-date-ideas";
import { siteProducts } from "@/lib/products";
import { caseStudies, storeCheckedAt } from "@/lib/case-studies";
import { STUDIO_HOME_LAST_MODIFIED, STUDIO_URL } from "@/lib/seo";

const newestLogDate = [...logEntries].sort((a, b) => (a.date < b.date ? 1 : -1))[0]?.date ?? STUDIO_HOME_LAST_MODIFIED;

/**
 * One sitemap, one host. Product routes come from the registry so a product
 * cannot be listed without a page, and dates are the registry's verification
 * dates rather than build timestamps. /start and /crm are deliberately absent.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const fixed = [
    { path: "/services", lastModified: "2026-10-15", priority: 0.9, changeFrequency: "monthly" as const },
    { path: "/work-with-us", lastModified: "2026-10-15", priority: 0.9, changeFrequency: "monthly" as const },
    { path: "/audit", lastModified: "2026-10-15", priority: 0.9, changeFrequency: "monthly" as const },
    { path: "", lastModified: STUDIO_HOME_LAST_MODIFIED, priority: 1, changeFrequency: "weekly" as const },
    { path: "/shipped", lastModified: "2026-09-13", priority: 0.9, changeFrequency: "monthly" as const },
    { path: "/for-you", lastModified: "2026-12-23", priority: 0.9, changeFrequency: "monthly" as const },
    { path: "/learn", lastModified: "2026-12-27", priority: 0.8, changeFrequency: "monthly" as const },
    { path: "/learn/manga", lastModified: "2026-12-27", priority: 0.7, changeFrequency: "monthly" as const },
    { path: "/manga", lastModified: "2026-12-07", priority: 0.8, changeFrequency: "monthly" as const },
    { path: "/shinka", lastModified: "2026-12-23", priority: 0.8, changeFrequency: "monthly" as const },
    { path: "/namaru-masakame", lastModified: "2026-12-23", priority: 0.8, changeFrequency: "monthly" as const },
    { path: "/cash-cow", lastModified: "2026-12-07", priority: 0.8, changeFrequency: "monthly" as const },
    { path: "/lab", lastModified: "2026-09-13", priority: 0.8, changeFrequency: "monthly" as const },
    { path: "/log", lastModified: newestLogDate, priority: 0.7, changeFrequency: "weekly" as const },
    { path: "/blake", lastModified: "2026-09-13", priority: 0.8, changeFrequency: "monthly" as const },
    { path: "/work-with-me", lastModified: "2026-09-13", priority: 0.9, changeFrequency: "monthly" as const },
    { path: "/resume", lastModified: "2026-09-10", priority: 0.4, changeFrequency: "monthly" as const },
    { path: "/privacy", lastModified: "2026-09-13", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/terms", lastModified: "2027-01-01", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/dreamcatcher/privacy", lastModified: "2026-10-11", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/dreamcatcher/support", lastModified: "2026-10-11", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/old-dog/privacy", lastModified: "2026-09-20", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/old-dog/support", lastModified: "2026-09-20", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/cash-cow/privacy", lastModified: "2026-12-02", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/cash-cow/support", lastModified: "2026-12-02", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/its-a-date/privacy", lastModified: "2026-12-05", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/its-a-date/support", lastModified: "2026-12-05", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/preaching-to-the-choir/privacy", lastModified: "2026-09-16", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/preaching-to-the-choir/support", lastModified: "2026-09-16", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/way-in/privacy", lastModified: "2026-10-05", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/way-in/support", lastModified: "2026-10-05", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/trendi/privacy", lastModified: "2026-08-31", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/trendi/support", lastModified: "2026-08-13", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/forget-about-it/privacy", lastModified: "2026-09-10", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/forget-about-it/support", lastModified: "2026-09-10", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/you-know-ball/play", lastModified: "2026-07-17", priority: 0.5, changeFrequency: "monthly" as const },
    { path: "/you-know-ball/privacy", lastModified: "2026-07-17", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/you-know-ball/support", lastModified: "2026-07-17", priority: 0.3, changeFrequency: "yearly" as const },
    { path: "/you-know-ball/safety", lastModified: "2026-07-17", priority: 0.3, changeFrequency: "yearly" as const },
  ];

  const products = siteProducts
    .filter((product) => product.href.startsWith("/"))
    .map((product) => ({
      path: product.href,
      lastModified: product.verifiedAt,
      priority: product.section === "shipped" ? 0.9 : 0.7,
      changeFrequency: "monthly" as const,
    }));

  // It's a Date: the city date-idea guides (the app page comes from the registry), dated by when the spot lists were checked.
  const itsADate = [
    { path: IDEAS_PATH, lastModified: IDEAS_LAST_MODIFIED, priority: 0.7, changeFrequency: "monthly" as const },
    ...cities.map((city) => ({ path: city.path, lastModified: city.checked, priority: 0.7, changeFrequency: "monthly" as const })),
  ];

  // Case studies: one page per App Store app, dated by the last App Store check.
  const studies = [
    { path: "/case-studies", lastModified: storeCheckedAt, priority: 0.9, changeFrequency: "monthly" as const },
    ...caseStudies.map((study) => ({ path: `/case-studies/${study.slug}`, lastModified: storeCheckedAt, priority: 0.8, changeFrequency: "monthly" as const })),
  ];

  return [...fixed, ...products, ...itsADate, ...studies].map(({ path, ...rest }) => ({ url: `${STUDIO_URL}${path}`, ...rest }));
}
