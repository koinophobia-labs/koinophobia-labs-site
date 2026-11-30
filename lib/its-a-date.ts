import { STUDIO_URL } from "./seo";

/**
 * It's a Date: the one link both apps share ("Planned with It's a Date", the partner
 * invite, the check-in setup message). Until the app is in the stores the page says
 * "coming soon" and shows no store buttons; flip ITS_A_DATE_LIVE at launch.
 */
export const ITS_A_DATE_PATH = "/its-a-date";
export const ITS_A_DATE_URL = `${STUDIO_URL}${ITS_A_DATE_PATH}`;
export const ITS_A_DATE_OG_IMAGE = `${STUDIO_URL}/its-a-date/og.png`;

export const ITS_A_DATE_LIVE = false;
export const ITS_A_DATE_APP_STORE_ID = "6840362515";
export const ITS_A_DATE_APP_STORE_URL = `https://apps.apple.com/app/id${ITS_A_DATE_APP_STORE_ID}`;
export const ITS_A_DATE_ANDROID_PACKAGE = "com.koinophobialabs.itsadate";
export const ITS_A_DATE_PLAY_STORE_URL = `https://play.google.com/store/apps/details?id=${ITS_A_DATE_ANDROID_PACKAGE}`;

/**
 * The beta. Set ITS_A_DATE_TESTFLIGHT_URL to the TestFlight public link (https://testflight.apple.com/join/…)
 * once Blake creates one; until then "Join the beta" opens an email to Blake.
 */
export const ITS_A_DATE_TESTFLIGHT_URL: string | null = null;
export const ITS_A_DATE_BETA_EMAIL = "blake@koinophobialabs.com";

export type ItsADateCta = {
  href: string;
  label: string;
  /** The studio analytics event (AnalyticsBridge data-analytics marker). */
  event: "app_store_click" | "testflight_click";
  /** What the click leads to, for the analytics label. */
  target: "app-store" | "testflight" | "email";
};

/** Adds utm_source and the page name to an outbound https link, so the click is attributable per page. */
export function withUtm(href: string, page: string, medium = "its-a-date"): string {
  if (!/^https?:\/\//i.test(href)) return href;
  const url = new URL(href);
  url.searchParams.set("utm_source", "koinophobialabs");
  url.searchParams.set("utm_medium", medium);
  url.searchParams.set("utm_campaign", page);
  return url.toString();
}

/**
 * The one It's a Date call to action. LIVE → the App Store; before launch → the TestFlight public link, or an
 * email to Blake when there is no link yet. `page` names the page ("landing", "ideas", "ideas-chicago") so
 * Vercel Analytics and the store see which page converted.
 */
export function itsADateCta(page: string, live: boolean = ITS_A_DATE_LIVE, testflight: string | null = ITS_A_DATE_TESTFLIGHT_URL): ItsADateCta {
  if (live) return { href: withUtm(ITS_A_DATE_APP_STORE_URL, page), label: "Get it on the App Store", event: "app_store_click", target: "app-store" };
  if (testflight) return { href: withUtm(testflight, page), label: "Join the beta", event: "testflight_click", target: "testflight" };
  const subject = encodeURIComponent("It's a Date beta");
  const body = encodeURIComponent(`Hi Blake, I'd like to join the It's a Date beta on iPhone.\n\n(utm_source=koinophobialabs, page=${page})`);
  return { href: `mailto:${ITS_A_DATE_BETA_EMAIL}?subject=${subject}&body=${body}`, label: "Join the beta", event: "testflight_click", target: "email" };
}
