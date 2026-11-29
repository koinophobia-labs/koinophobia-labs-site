import type { NextConfig } from "next";

const DEV_HOST = "koinophobia.dev";
const DEV_PREVIEW_HOST = "preview.koinophobia.dev";
const STUDIO = "https://koinophobialabs.com";

/**
 * One studio, one domain.
 *
 * koinophobia.dev used to serve Blake's personal site from /dev/* through
 * host-scoped rewrites. A one-person studio with two homes split its proof
 * in half, so every personal URL now redirects, permanently, to the page
 * that replaced it on koinophobialabs.com. The specific map comes first;
 * a catch-all sends anything unmapped to the same path on the studio host.
 */
const PERSONAL_TO_STUDIO: Array<[string, string]> = [
  ["/", "/"],
  ["/products", "/shipped"],
  ["/products/career-forge", "/way-in"],
  ["/products/trendi", "/trendi"],
  ["/products/forget-about-it", "/forget-about-it"],
  ["/products/you-know-ball", "/lab/do-you-know-ball"],
  ["/products/concierge", "/work-with-me"],
  ["/products/koi-cave", "/log"],
  ["/products/:slug", "/lab/:slug"],
  ["/log", "/log"],
  ["/lab", "/lab"],
  ["/notes", "/log"],
  ["/notes/:slug", "/log"],
  ["/now", "/log"],
  ["/about", "/blake"],
  ["/connect", "/blake"],
  ["/resume", "/resume"],
];

/**
 * Studio-host routes retired by the rebuild. The agency offer, the concept
 * builds, the concierge page, and the old intake all land on the page that
 * does their job now.
 */
const RETIRED_STUDIO_ROUTES: Array<[string, string]> = [
  ["/process", "/work-with-me"],
  ["/revenue-leak-audit", "/audit"],
  ["/concierge", "/work-with-me"],
  ["/intake", "/start"],
  ["/products", "/shipped"],
  ["/about", "/blake"],
  ["/work", "/shipped"],
  ["/work/:slug", "/shipped"],
  ["/demos/:slug", "/shipped"],
  ["/you-know-ball", "/lab/do-you-know-ball"],
  ["/home", "/"],
  ["/now", "/log"],
  ["/connect", "/blake"],
  ["/notes", "/log"],
  ["/notes/:slug", "/log"],
  ["/dev/:path*", "/"],
];

/**
 * Preaching to the Choir invite links (/ptc/join#<secret>). The app-link
 * association files are extensionless or JSON and must be served as
 * application/json with no redirect; the invite page stays out of search.
 */
const PTC_INVITE_HEADERS = [
  { source: "/.well-known/apple-app-site-association", headers: [{ key: "Content-Type", value: "application/json" }] },
  { source: "/.well-known/assetlinks.json", headers: [{ key: "Content-Type", value: "application/json" }] },
  { source: "/ptc/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Referrer-Policy", value: "no-referrer" }] },
];

/** It's a Date shared plans and replies (/its-a-date/p#…, /its-a-date/r#…): the data is in the fragment; keep both out of search. */
const ITS_A_DATE_SHARE_HEADERS = ["/its-a-date/p", "/its-a-date/r"].map(source => ({
  source,
  headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }, { key: "Referrer-Policy", value: "no-referrer" }],
}));

const nextConfig: NextConfig = {
  serverExternalPackages: ['@koinophobia/site-auditor','playwright-core','@sparticuz/chromium'],
  // External browser packages load runtime assets through dynamic paths. Trace them explicitly.
  outputFileTracingIncludes: {
    '/api/appstore/*': ['./lib/appstore/certs/*.cer'],
    '/team/api/apple-payment-received': ['./lib/appstore/certs/*.cer'],
    '/api/jobs/*': [
      './node_modules/@koinophobia/site-auditor/dist/**/*',
      './node_modules/playwright-core/**/*',
      './node_modules/@sparticuz/chromium/bin/**/*',
    ],
    '/team/api/*': [
      './node_modules/@koinophobia/site-auditor/dist/**/*',
      './node_modules/playwright-core/**/*',
      './node_modules/@sparticuz/chromium/bin/**/*',
    ],
  },
  async headers() { return [...["/team/:path*", "/go/:path*", "/pay/:path*", "/start/:path*", "/payment/:path*"].map(source => ({ source, headers: [{key:"X-Robots-Tag",value:"noindex, nofollow, noarchive"},{key:"Cache-Control",value:"private, no-store"},{key:"Referrer-Policy",value:"no-referrer"}] })), ...PTC_INVITE_HEADERS, ...ITS_A_DATE_SHARE_HEADERS]; },

  images: {
    // App screenshots use responsive next/image optimization.
  },
  async redirects() {
    return [
      // The personal hosts leave for the studio host, permanently.
      ...[DEV_HOST, DEV_PREVIEW_HOST].flatMap((host) => [
        ...PERSONAL_TO_STUDIO.map(([source, destination]) => ({
          source,
          has: [{ type: "host" as const, value: host }],
          destination: `${STUDIO}${destination}`,
          permanent: true,
        })),
        {
          source: "/:path*",
          has: [{ type: "host" as const, value: host }],
          destination: `${STUDIO}/:path*`,
          permanent: true,
        },
      ]),
      // Retired studio routes.
      ...RETIRED_STUDIO_ROUTES.map(([source, destination]) => ({
        source,
        destination,
        permanent: true,
      })),
    ];
  },
};

export default nextConfig;
