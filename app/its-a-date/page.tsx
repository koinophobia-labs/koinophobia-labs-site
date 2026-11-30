import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { ItsADateCtaBand, ItsADateCtaButton } from "@/components/its-a-date/ItsADateCta";
import {
  ITS_A_DATE_APP_STORE_ID,
  ITS_A_DATE_LIVE,
  ITS_A_DATE_OG_IMAGE,
  ITS_A_DATE_URL,
} from "@/lib/its-a-date";
import { ITS_A_DATE_DEMO } from "@/lib/its-a-date-demo";
import { cities, IDEAS_PATH } from "@/lib/its-a-date-ideas";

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

const VIBES = ["Cozy", "Lively", "Culture", "Play", "Outdoors"];

export default function ItsADatePage() {
  return <div className="iad-land">
    <main>
      <header className="iad-scene iad-scene--hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/its-a-date/art/mode-first-date.webp" width={1200} height={904} alt="A painting of a couple at a café table on a sunny square" fetchPriority="high" />
        <div className="iad-scene__text">
          <p className="iad-land__eyebrow">It&rsquo;s a Date</p>
          <h1 className="iad-land__hook">Your wingman for real dates.</h1>
          <p className="iad-land__line">Plans for two that fit your town, your budget and tonight&rsquo;s mood.</p>
          <ItsADateCtaButton page={PAGE} />
        </div>
      </header>

      <section className="iad-land__section" aria-labelledby="iad-vibe">
        <div className="iad-pair">
          <figure className="iad-scene iad-scene--tall">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/its-a-date/art/rooftop-sunset.webp" width={900} height={1194} alt="A painting of a couple on a rooftop at sunset" loading="lazy" />
            <figcaption className="iad-scene__tag">Rooftop sunset</figcaption>
          </figure>
          <span className="iad-pair__or" aria-hidden="true">or</span>
          <figure className="iad-scene iad-scene--tall">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/its-a-date/art/live-jazz.webp" width={900} height={1194} alt="A painting of a jazz trio playing in a warm red club" loading="lazy" />
            <figcaption className="iad-scene__tag">Live jazz</figcaption>
          </figure>
        </div>
        <div className="iad-land__caption">
          <h2 id="iad-vibe">Find your vibe in pictures.</h2>
          <p>Tap the one you&rsquo;d rather. A few rounds, no forms.</p>
        </div>
      </section>

      <section className="iad-land__section" aria-labelledby="iad-bar">
        <div className="iad-scene iad-scene--wide">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/its-a-date/art/hdr-tonight.webp" width={1200} height={904} alt="A painting of a couple walking a lantern-lit street at night" loading="lazy" />
          <div className="iad-glass" role="img" aria-label="The vibe bar: slide across Cozy, Lively, Culture, Play and Outdoors">
            {VIBES.map((vibe, index) => <span key={vibe} className={index === 1 ? "iad-glass__chip is-on" : "iad-glass__chip"}>{vibe}</span>)}
          </div>
        </div>
        <div className="iad-land__caption">
          <h2 id="iad-bar">Slide to change the night.</h2>
          <p>One glass bar. Move it and the plan changes with you.</p>
        </div>
      </section>

      <section className="iad-land__section" aria-labelledby="iad-spots">
        <div className="iad-scene iad-scene--tall iad-scene--solo">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/its-a-date/art/chefs-counter.webp" width={900} height={1194} alt="A painting of a couple at a chef's counter watching dinner being plated" loading="lazy" />
          <div className="iad-scene__text">
            <h2 id="iad-spots">Spots we&rsquo;d send a friend to.</h2>
            <p className="iad-land__line">Hand-picked places where two people sit down and stay a while. Black-owned spots are labeled.</p>
            <Link className="iad-cta iad-cta--ghost" href={IDEAS_PATH}>See date ideas in 10 cities</Link>
          </div>
        </div>
      </section>

      <section className="iad-land__section" aria-labelledby="iad-demo">
        <figure className="iad-demo">
          {ITS_A_DATE_DEMO.src
            ? <video src={ITS_A_DATE_DEMO.src} poster={ITS_A_DATE_DEMO.poster} muted playsInline controls preload="metadata" aria-label={ITS_A_DATE_DEMO.alt} />
            // eslint-disable-next-line @next/next/no-img-element
            : <img src={ITS_A_DATE_DEMO.poster} width={1200} height={904} alt={ITS_A_DATE_DEMO.alt} loading="lazy" />}
          {ITS_A_DATE_DEMO.src ? null : <span className="iad-demo__soon">Demo clip coming soon</span>}
        </figure>
        <div className="iad-land__caption">
          <h2 id="iad-demo">A plan in four taps.</h2>
          <p>Two other ideas if it isn&rsquo;t quite right.</p>
        </div>
      </section>

      <nav className="iad-land__section iad-cities" aria-label="Date ideas by city">
        <h2>Date ideas near you</h2>
        <ul>
          {cities.map((city) => <li key={city.slug}><Link href={city.path}>{city.name}</Link></li>)}
        </ul>
      </nav>

      <ItsADateCtaBand page={PAGE} />
      <p className="iad-page__studio iad-land__studio">From <Link href="/">Koinophobia Labs</Link></p>
    </main>
  </div>;
}
