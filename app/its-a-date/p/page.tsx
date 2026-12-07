import type { Metadata, Viewport } from "next";
import Link from "next/link";
import SharedPlanView from "./SharedPlanView";
import { ITS_A_DATE_OG_IMAGE } from "@/lib/its-a-date";
import { ITS_A_DATE_PLAN_URL } from "@/lib/its-a-date-share";
import StudioMark from "@/components/brand/StudioMark";

const title = "A date plan for you";
const description = "Heart the stops you love, add a word, and send it back. Planned with It's a Date.";

// Static metadata only: the plan is in the URL fragment, which never reaches
// the server, so nothing here can or does depend on it.
export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: ITS_A_DATE_PLAN_URL },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  openGraph: {
    type: "website",
    siteName: "It's a Date",
    url: ITS_A_DATE_PLAN_URL,
    title,
    description,
    images: [{ url: ITS_A_DATE_OG_IMAGE, width: 1200, height: 630, type: "image/png", alt: "It's a Date: a cream jar on wine" }],
  },
  twitter: { card: "summary_large_image", title, description, images: [ITS_A_DATE_OG_IMAGE] },
};

export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: "#F6F0E7",
};

export default function ItsADatePlanPage() {
  return <div className="iad-page iad-page--plan">
    <main className="iad-plan">
      <SharedPlanView />
      <p className="iad-page__studio"><Link className="iad-studio-link" href="/" aria-label="From Koinophobia Labs, home"><StudioMark size={32} /><span>From Koinophobia Labs</span></Link></p>
    </main>
  </div>;
}
