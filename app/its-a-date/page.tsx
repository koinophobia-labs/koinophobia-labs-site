import type { Metadata, Viewport } from "next";
import Link from "next/link";
import {
  ITS_A_DATE_APP_STORE_ID,
  ITS_A_DATE_APP_STORE_URL,
  ITS_A_DATE_LIVE,
  ITS_A_DATE_OG_IMAGE,
  ITS_A_DATE_PLAY_STORE_URL,
  ITS_A_DATE_URL,
} from "@/lib/its-a-date";

const title = "It's a Date";
const description = "A date planner for two: ideas that fit your town, your budget and tonight's mood, one shared jar and a photo book of the dates you've had.";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: ITS_A_DATE_URL },
  // Not indexed until the app is in the stores.
  robots: { index: ITS_A_DATE_LIVE, follow: ITS_A_DATE_LIVE },
  ...(ITS_A_DATE_LIVE ? { itunes: { appId: ITS_A_DATE_APP_STORE_ID } } : {}),
  openGraph: {
    type: "website",
    siteName: "It's a Date",
    url: ITS_A_DATE_URL,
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

export default function ItsADatePage() {
  return <div className="iad-page">
    <main className="iad-page__card">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="iad-page__icon" src="/its-a-date/icon.png" width={88} height={88} alt="" />
      <p className="iad-page__eyebrow">It&rsquo;s a Date</p>
      <h1 className="iad-page__title">Plan dates you&rsquo;ll both look forward to.</h1>
      <p className="iad-page__lede">
        Ideas that fit your town, your budget and tonight&rsquo;s mood. One jar of ideas for the two of you,
        and a photo book of the dates you&rsquo;ve had.
      </p>
      <ul className="iad-page__points">
        <li>A plan in four taps, with two other ideas if it isn&rsquo;t quite right</li>
        <li>Your jar and book shared between your phones, end-to-end encrypted</li>
        <li>No account. Your location is never shared with your partner</li>
        <li>First dates: public spots and a check-in with a friend</li>
      </ul>
      {ITS_A_DATE_LIVE
        ? <div className="iad-page__stores">
            <a className="iad-page__button iad-page__button--primary" href={ITS_A_DATE_APP_STORE_URL}>Get it on the App Store</a>
            <a className="iad-page__button" href={ITS_A_DATE_PLAY_STORE_URL}>Get it on Google Play</a>
          </div>
        : <p className="iad-page__soon">Coming soon to iPhone and Android.</p>}
      <p className="iad-page__studio">From <Link href="/">Koinophobia Labs</Link></p>
    </main>
  </div>;
}
