import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { ITS_A_DATE_OG_IMAGE, ITS_A_DATE_PATH } from "@/lib/its-a-date";
import { ITS_A_DATE_REPLY_URL } from "@/lib/its-a-date-share";
import StudioMark from "@/components/brand/StudioMark";

const title = "Hearts for your date plan";
const description = "Open this on the phone that has It's a Date.";

// The reply rides in the URL fragment for the app to read (universal link /
// app link). This page is only the fallback when the app isn't installed, so
// it never reads the fragment at all.
export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: ITS_A_DATE_REPLY_URL },
  robots: { index: false, follow: false },
  referrer: "no-referrer",
  openGraph: {
    type: "website",
    siteName: "It's a Date",
    url: ITS_A_DATE_REPLY_URL,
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

export default function ItsADateReplyPage() {
  return <div className="iad-page">
    <main className="iad-page__card">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="iad-page__icon" src="/its-a-date/icon.png" width={88} height={88} alt="" />
      <p className="iad-page__eyebrow">It&rsquo;s a Date</p>
      <h1 className="iad-page__title">Open this on the phone that has It&rsquo;s a Date.</h1>
      <p className="iad-page__lede">These are hearts for a date plan. They show up on the plan when you open this link where the app is installed.</p>
      <a className="iad-page__button iad-page__button--primary" href={ITS_A_DATE_PATH}>Get the app</a>
      <p className="iad-page__studio"><Link className="iad-studio-link" href="/" aria-label="From Koinophobia Labs, home"><StudioMark size={32} /><span>From Koinophobia Labs</span></Link></p>
    </main>
  </div>;
}
