import type { Metadata } from "next";
import Link from "next/link";
import { preload } from "react-dom";
import { ArrowDown, ArrowRight, ArrowUpRight } from "lucide-react";
import Dive from "@/components/dive/Dive";
import { BookHold, CoverHold, PhoneHold } from "@/components/dive/Holds";
import { LabCard, ProductCard } from "@/components/site/Cards";
import VolTwo from "@/components/namaru/VolTwo";
import AppStoreBadge from "@/components/site/AppStoreBadge";
import Masthead from "@/components/site/Masthead";
import StudioMark from "@/components/brand/StudioMark";
import NowStrip from "@/components/site/NowStrip";
import StickyStart from "@/components/site/StickyStart";
import { BOOK_PAGES, PHONE_APPS, STOPS } from "@/lib/dive";
import { NAMARU_PAGES, NAMARU_PATH } from "@/lib/namaru";
import { MANGA_PATH, SHINKA_DESCRIPTION, SHINKA_PATH } from "@/lib/manga";
import {
  engagementTerms,
  heroOffer,
  labProducts,
  replyPromise,
  shippedProducts,
} from "@/lib/products";
import { LINKS } from "@/lib/links";
import { withLiveListings } from "@/lib/app-store";
import {
  STUDIO_DESCRIPTION,
  STUDIO_SCHEMA,
  STUDIO_SOCIAL_IMAGE,
  STUDIO_TITLE,
  STUDIO_URL,
} from "@/lib/seo";

export const metadata: Metadata = {
  title: STUDIO_TITLE,
  description: STUDIO_DESCRIPTION,
  alternates: { canonical: `${STUDIO_URL}/` },
  openGraph: {
    type: "website",
    siteName: "Koinophobia Labs",
    url: `${STUDIO_URL}/`,
    title: STUDIO_TITLE,
    description: STUDIO_DESCRIPTION,
    images: [STUDIO_SOCIAL_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: STUDIO_TITLE,
    description: STUDIO_DESCRIPTION,
    images: ["/brand/social-card"],
  },
};

const firstSentence = (text: string) => text.match(/^.*?[.!?](?=\s|$)/)?.[0] ?? text;

/**
 * The homepage: one dive, seven stops. The words are ordinary HTML; the koi,
 * the phone and the books are drawn behind them by components/dive. Every fact
 * about an app is read from lib/products.ts, which reads lib/dev/universe.ts.
 */
export default async function Home() {
  // The poster is the largest first paint; the 3D world arrives after it.
  preload("/koi/poster-surface.webp", { as: "image", fetchPriority: "high" });
  const shipped = await withLiveListings(shippedProducts);
  const onPhone = PHONE_APPS.flatMap((app) => {
    const product = shipped.find((p) => p.slug === app.slug);
    return product ? [{ ...app, product }] : [];
  });
  const alsoShipped = shipped.filter((p) => !onPhone.some((app) => app.slug === p.slug));

  return (
    <div className="kw dv">
      <a className="dv__skip" href="#surface-copy">Skip to the page</a>
      <Dive />
      <Masthead />

      <nav className="dv__map" aria-label="Journey">
        {STOPS.map((stop, index) => (
          <a key={stop.id} href={`#${stop.id}`} data-stop-link={stop.id} aria-current={index === 0 ? "location" : undefined}>
            <span>{stop.label}</span>
          </a>
        ))}
      </nav>

      <main>
        {/* ---------------------------------------------------- Surface */}
        <section className="dest dest--surface" id="surface" data-stop="surface" aria-labelledby="surface-title">
          <div className="dv__copy" id="surface-copy" tabIndex={-1}>
            <p className="dv__kicker">A one-person software studio · Chicago</p>
            <h1 id="surface-title">Nothing here stayed an idea.</h1>
            <p className="dv__lede">
              Koinophobia Labs is Blake Taylor: {shippedProducts.length} apps on the App Store, two
              manga on Kindle, and software built for other people.
            </p>
            <div className="dv__actions">
              <a className="btn btn--primary ai" href="#shipped">See the apps <ArrowDown size={16} aria-hidden="true" /></a>
              <a className="btn ai" href="#work">Work with Blake <ArrowRight size={16} aria-hidden="true" /></a>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------- Apps */}
        <section className="dest dest--shipped" id="shipped" data-stop="shipped" aria-labelledby="shipped-title">
          <div className="dv__intro">
            <h2 id="shipped-title">Built by one person. Downloadable by anyone.</h2>
          </div>
          {onPhone.map(({ product, accent, line, shots }) => (
            <article className="dv__app" key={product.slug} style={{ "--accent": accent } as React.CSSProperties}>
              <div className="dv__copy">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="dv__icon" src={`/apps/icons/${product.slug}.webp`} alt="" width={512} height={512} loading="lazy" decoding="async" />
                <h3><Link href={product.href}>{product.name}</Link></h3>
                <p>{line ?? firstSentence(product.blurb)}</p>
                <div className="dv__actions">
                  {product.appStore ? <AppStoreBadge product={product.slug} url={product.appStore.url} placement="home" /> : null}
                  <Link className="dv__more" href={product.href}>See {product.name} <ArrowUpRight size={15} aria-hidden="true" /></Link>
                </div>
                {product.appStore?.rating ? <p className="dv__rating">{product.appStore.rating}</p> : null}
                <p className="dv__fine">{product.platforms} · {product.chip}</p>
              </div>
              <PhoneHold name={product.name} shots={shots} accent={accent} />
            </article>
          ))}
          <div className="dv__also">
            <h3>Also on the App Store</h3>
            <div className="cards">
              {alsoShipped.map((product, index) => (
                <ProductCard key={product.slug} product={product} index={index} placement="home" />
              ))}
            </div>
            <Link className="dv__more" href="/shipped">All the apps <ArrowUpRight size={15} aria-hidden="true" /></Link>
          </div>
        </section>

        {/* ------------------------------------------------------ Manga */}
        <section className="dest dest--manga" id="manga" data-stop="manga" aria-labelledby="manga-title">
          <div className="dv__book">
            <BookHold title="Namaru Masakame, Vol. 1" cover="/namaru/cover.webp" back="/namaru/back.webp" spine="/namaru/spine.webp" pages={NAMARU_PAGES.slice(0, BOOK_PAGES).map((p) => p.src)} />
            <div className="dv__copy">
              <p className="dv__kicker"><Link href={MANGA_PATH}>Two manga, on Kindle</Link></p>
              <h2 id="manga-title">Namaru Masakame</h2>
              <p>Open it and turn the pages.</p>
              <div className="dv__actions">
                <Link className="btn btn--primary ai" href={NAMARU_PATH} data-analytics="book_click" data-analytics-label="namaru">Read chapters 1 to 3 free</Link>
              </div>
              <VolTwo />
            </div>
          </div>
          <div className="dv__book dv__book--flip">
            <div className="dv__copy">
              <h2>SHINKA: Number One Is Dead</h2>
              <p>{SHINKA_DESCRIPTION[1]}</p>
              <div className="dv__actions">
                <Link className="btn btn--primary ai" href={SHINKA_PATH} data-analytics="book_click" data-analytics-label="shinka">See SHINKA</Link>
              </div>
            </div>
            <CoverHold title="SHINKA" covers={[
              { name: "Vol. 1", front: "/shinka/cover.webp", back: "/shinka/back.webp", spine: "/shinka/spine.webp" },
              { name: "Vol. 2", front: "/shinka/vol2-cover.webp", back: "/shinka/vol2-back.webp", spine: "/shinka/vol2-spine.webp" },
            ]} />
          </div>
        </section>

        {/* -------------------------------------------------------- Lab */}
        <section className="dest dest--lab" id="lab" data-stop="lab" aria-labelledby="lab-title">
          <div className="dv__wide">
            <h2 id="lab-title">The part of the studio that isn&apos;t finished, on purpose.</h2>
            <div className="lab-list">
              {labProducts.map((product, index) => (
                <LabCard key={product.slug} product={product} index={index} />
              ))}
            </div>
            <Link className="dv__more" href="/lab">Open the lab <ArrowUpRight size={15} aria-hidden="true" /></Link>
          </div>
        </section>

        {/* ------------------------------------------------------ Blake */}
        <section className="dest dest--blake" id="blake" data-stop="blake" aria-labelledby="blake-title">
          <div className="dv__blake">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/blake/portrait-2026-09-14.jpg" alt="Blake Taylor on a bridge over the Chicago River" width={736} height={920} loading="lazy" decoding="async" />
            <div className="dv__copy">
              <h2 id="blake-title">Laid off in July. {shippedProducts.length} apps on the App Store now.</h2>
              <p className="voice">&ldquo;The simulator votes. The device decides.&rdquo;</p>
              <p>
                Blake Taylor spent three years in sportsbook operations. When the role ended in July
                2026 he started building the tools he wished he&apos;d had, and didn&apos;t stop. He
                designs, writes, builds, tests and ships everything on this site, using AI coding agents
                the way a woodworker uses power tools: for speed, never for judgment.
              </p>
              <Link className="dv__more" href="/blake">More about Blake <ArrowUpRight size={15} aria-hidden="true" /></Link>
            </div>
          </div>
        </section>

        {/* ----------------------------------------------- Work with me */}
        <section className="dest dest--work" id="work" data-stop="work" aria-labelledby="work-title">
          <div className="dv__wide">
            <h2 id="work-title">Have an idea that deserves to exist? Bring it.</h2>
            <Link className="dv__door dv__door--hero ai" href={heroOffer.href} data-analytics="inquiry_start" data-analytics-label="home_hero_offer">
              <b>{heroOffer.title}</b>
              <span>I&apos;ve shipped {shippedProducts.length} of my own. {heroOffer.body}</span>
              <span className="dv__price">{heroOffer.price}</span>
              <span className="dv__more">See how it works <ArrowUpRight size={15} aria-hidden="true" /></span>
            </Link>
            <div className="dv__doors">
              <Link className="dv__door ai" href="/for-you">
                <span className="dv__kicker">For you</span>
                <b>Got an idea? Let’s make it real.</b>
                <span>Lessons, one-page websites and small apps. No business needed.</span>
                <span className="dv__more">See what you can get <ArrowUpRight size={15} aria-hidden="true" /></span>
              </Link>
              <Link className="dv__door ai" href="/work-with-us?src=home">
                <span className="dv__kicker">For Chicago owners &amp; operators</span>
                <b>Find what’s slowing the business down.</b>
                <span>Software, AI systems, and a $250 Revenue Leak Audit with a written plan.</span>
                <span className="dv__more">Work With Us <ArrowUpRight size={15} aria-hidden="true" /></span>
              </Link>
            </div>
            <dl className="dv__terms" aria-label="Terms">
              {engagementTerms.map((term) => (
                <div key={term.title}><dt>{term.title}</dt><dd>{term.body}</dd></div>
              ))}
            </dl>
            <div className="dv__actions">
              <Link className="btn btn--primary ai" href="/start" data-analytics="inquiry_start" data-analytics-label="home_work">Start a project <ArrowRight size={16} aria-hidden="true" /></Link>
              <Link className="btn ai" href="/work-with-me">How engagements work</Link>
              <Link className="btn ai" href="/work-with-me#app-store-packages">App Store launch packages</Link>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------------ Start */}
        <section className="dest dest--start" id="start" data-stop="start" aria-labelledby="start-title">
          <div className="dv__finale">
            <h2 id="start-title">Tell me the idea. I&apos;ll tell you what it takes.</h2>
            <p>Two paragraphs are enough. You&apos;ll hear back from Blake {replyPromise}.</p>
            <div className="dv__actions" data-koi-circle>
              <Link className="btn btn--primary btn--grand ai" href="/start" data-analytics="inquiry_start" data-analytics-label="home_start">Start a project <ArrowRight size={18} aria-hidden="true" /></Link>
            </div>
            <Link className="dv__more" href="/start" data-analytics="founder_link_click" data-analytics-label="email">Ask Blake a question <ArrowUpRight size={14} aria-hidden="true" /></Link>
          </div>
          <div className="dv__end">
            <NowStrip />
            <footer className="dv__footer">
              <span className="dv__footer-brand"><StudioMark size={64} />Koinophobia Labs · Chicago</span>
              <nav aria-label="Footer">
                <Link href="/shipped">Apps</Link>
                <Link href="/manga">Manga</Link>
                <Link href="/work-with-me">Work with me</Link>
                <Link href="/blake">About</Link>
                <Link href="/lab">Lab</Link>
                <Link href="/log">Log</Link>
                <Link href="/privacy">Privacy</Link>
              </nav>
              <a href={LINKS.tiktok} target="_blank" rel="noreferrer" data-analytics="founder_link_click" data-analytics-label="tiktok">TikTok</a>
              <a href="#surface">Return to the surface</a>
              <span className="dv__sign">Fear ordinary.</span>
            </footer>
          </div>
        </section>
      </main>

      <StickyStart after="shipped" before="start" />

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(STUDIO_SCHEMA) }}
      />
    </div>
  );
}
