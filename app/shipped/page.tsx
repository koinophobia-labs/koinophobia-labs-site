import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { PhoneHold } from "@/components/dive/Holds";
import AppStoreBadge from "@/components/site/AppStoreBadge";
import { PHONE_APPS } from "@/lib/dive";
import Dive from "@/components/dive/Dive";
import Masthead from "@/components/site/Masthead";
import SiteFooter from "@/components/site/SiteFooter";
import StickyStart from "@/components/site/StickyStart";
import { withLiveListings } from "@/lib/app-store";
import { shippedProducts, type SiteProduct } from "@/lib/products";
import { STUDIO_URL, socialCard } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Shipped",
  description:
    `${shippedProducts.length} apps built by one person, on the App Store now, with what each one can't do yet.`,
  alternates: { canonical: `${STUDIO_URL}/shipped` },
  openGraph: { url: `${STUDIO_URL}/shipped`, title: "Shipped · Koinophobia Labs", images: [socialCard("Nine apps. One builder. On the App Store now.", "Shipped")] },
};

/** Mac apps keep their Mac windows; a phone would show something that isn't true. */
const WINDOWS: Record<string, { src: string; alt: string }> = {
  "teachers-pet": { src: "/apps/teachers-pet/shot-2.png", alt: "Teacher's Pet: a Grade 8 Mathematics course on the Mac" },
  "old-dog": { src: "/apps/old-dog/shot-1.png", alt: "Old Dog: today's lesson on the Mac" },
};

function AppWords({ product, line }: { product: SiteProduct; line?: string }) {
  return (
    <div className="dv__copy">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="dv__icon" src={`/apps/icons/${product.slug}.webp`} alt="" width={512} height={512} loading="lazy" decoding="async" />
      <h2><Link href={product.href}>{product.name}</Link></h2>
      <p>{line ?? product.blurb}</p>
      <div className="dv__actions">
        {product.appStore ? <AppStoreBadge product={product.slug} url={product.appStore.url} placement="shipped" /> : null}
        <Link className="dv__more" href={product.href}>See {product.name} <ArrowUpRight size={15} aria-hidden="true" /></Link>
      </div>
      <p className="dv__fine">{product.platforms} · {product.chip}</p>
      <details className="dv__details">
        <summary>What it can&apos;t do yet</summary>
        <p>{product.notYetShort}</p>
        {product.appStore ? <p>v{product.appStore.version} · verified {product.appStore.verifiedAt}</p> : null}
      </details>
    </div>
  );
}

export default async function ShippedPage() {
  const shipped = await withLiveListings(shippedProducts);
  const onPhone = PHONE_APPS.flatMap((app) => {
    const product = shipped.find((p) => p.slug === app.slug);
    return product ? [{ ...app, product }] : [];
  });
  const others = shipped.filter((p) => !onPhone.some((app) => app.slug === p.slug));
  return (
    <div className="site dv dv--tab">
      <Dive />
      <Masthead />
      <main className="shell page">
        <header className="page-head">
          <p className="k s">
            <b>Shipped</b> · on the App Store now
          </p>
          <h1 className="s" style={{ "--i": 1 } as React.CSSProperties}>
            Nine apps. One builder. On the App Store now.
          </h1>
          <p className="lede s" style={{ "--i": 2 } as React.CSSProperties}>
            Choose an app, watch a short demo, or download it from the App Store.
            The listings are published under Blake Taylor&apos;s developer account.
          </p>
        </header>

        <section data-stop="shipped" aria-label="Apps on the phone">
          {onPhone.map(({ product, accent, line, shots }) => (
            <article className="dv__app" key={product.slug} style={{ "--accent": accent } as React.CSSProperties}>
              <AppWords product={product} line={line} />
              <PhoneHold name={product.name} shots={shots} accent={accent} />
            </article>
          ))}
        </section>

        <section data-stop="work" aria-label="More apps">
          {others.map((product) => {
            const art = WINDOWS[product.slug] ?? product.screens[0];
            return (
              <article className="dv__app dv__app--flat" key={product.slug}>
                <AppWords product={product} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {art ? <img className={`dv__window${WINDOWS[product.slug] ? "" : " dv__window--tall"}`} src={art.src} alt={art.alt} loading="lazy" decoding="async" /> : null}
              </article>
            );
          })}
        </section>

        <section className="sec glass" aria-labelledby="shipped-end">
          <h2 id="shipped-end" className="s">
            Want one of these built for your idea?
          </h2>
          <p className="lede s" style={{ "--i": 1 } as React.CSSProperties}>
            The same pipeline is for hire: native Apple apps, working prototypes, and AI features
            with a deterministic frame.
          </p>
          <div className="actions s" style={{ "--i": 2 } as React.CSSProperties}>
            <Link className="btn btn--primary ai" href="/work-with-me">
              Work with me <ArrowRight size={15} aria-hidden="true" />
            </Link>
            <Link className="btn" href="/case-studies">
              Read the case studies <ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </section>

        <SiteFooter />
      </main>
      <StickyStart after="shipped-end" />
    </div>
  );
}
