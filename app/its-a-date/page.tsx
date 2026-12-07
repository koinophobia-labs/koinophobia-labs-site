import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { ItsADateCtaBand, ItsADateCtaButton } from "@/components/its-a-date/ItsADateCta";
import {
  ITS_A_DATE_APP_STORE_ID,
  ITS_A_DATE_LIVE,
  ITS_A_DATE_OG_IMAGE,
  ITS_A_DATE_URL,
} from "@/lib/its-a-date";
import { cities } from "@/lib/its-a-date-ideas";
import StudioMark from "@/components/brand/StudioMark";

const title = "It's a Date: your wingman for real dates";
const description = "Find your vibe in a few pictures, slide to change tonight's plan, and go to spots we'd send a friend to. A date planner for two.";
const PAGE = "landing";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  alternates: { canonical: ITS_A_DATE_URL },
  robots: { index: true, follow: true },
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

const STEPS = [
  { label: "Pick your vibe", src: "/its-a-date/art/rooftop-sunset.webp", alt: "A painting of a couple on a rooftop at sunset" },
  { label: "Get a real plan", src: "/its-a-date/art/chefs-counter.webp", alt: "A painting of a couple at a chef's counter watching dinner being plated" },
  { label: "Go.", src: "/its-a-date/art/hdr-tonight.webp", alt: "A painting of a couple walking a lantern-lit street at night" },
];

// Calm and picture-led: one hero painting, three small "how it works" tiles, city chips, one closing CTA.
// The demo slot (lib/its-a-date-demo.ts) comes back here once there is a clip.
export default function ItsADatePage() {
  return <div className="iad-land">
    <main>
      <header className="iad-scene iad-scene--hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/its-a-date/art/mode-first-date.webp" width={1200} height={904} alt="A painting of a couple at a café table on a sunny square" fetchPriority="high" />
        <div className="iad-scene__text">
          <h1 className="iad-land__hook">Your wingman for real dates.</h1>
          <p className="iad-land__line">Date night, planned for two.</p>
          <ItsADateCtaButton page={PAGE} />
        </div>
      </header>

      <section className="iad-land__section" aria-label="How it works">
        <ol className="iad-steps">
          {STEPS.map((step) => <li key={step.label} className="iad-step">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={step.src} width={900} height={1194} alt={step.alt} loading="lazy" />
            <span className="iad-step__label">{step.label}</span>
          </li>)}
        </ol>
      </section>

      <nav className="iad-land__section iad-cities" aria-labelledby="iad-near">
        <h2 id="iad-near">Date ideas near you</h2>
        <ul>
          {cities.map((city) => <li key={city.slug}><Link href={city.path}>{city.name}</Link></li>)}
        </ul>
      </nav>

      <ItsADateCtaBand page={PAGE} title="Plan your next date." />
      <p className="iad-page__studio iad-land__studio"><Link className="iad-studio-link" href="/" aria-label="From Koinophobia Labs, home"><StudioMark size={32} /><span>From Koinophobia Labs</span></Link></p>
    </main>
  </div>;
}
