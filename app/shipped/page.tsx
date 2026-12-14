import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ProductCard } from "@/components/site/Cards";
import Masthead from "@/components/site/Masthead";
import SiteFooter from "@/components/site/SiteFooter";
import StickyStart from "@/components/site/StickyStart";
import { withLiveListings } from "@/lib/app-store";
import { shippedProducts } from "@/lib/products";
import { STUDIO_URL, socialCard } from "@/lib/seo";

export const metadata: Metadata = {
  title: "Shipped",
  description:
    "Trendi, Forget About It, Way In, Old Dog, and Preaching to the Choir: five apps built by one person, on the App Store now, with what each one can't do yet.",
  alternates: { canonical: `${STUDIO_URL}/shipped` },
  openGraph: { url: `${STUDIO_URL}/shipped`, title: "Shipped · Koinophobia Labs", images: [socialCard("Eight apps. One builder. On the App Store now.", "Shipped")] },
};

export default async function ShippedPage() {
  const shipped = await withLiveListings(shippedProducts);
  return (
    <div className="site" data-motion-shell>
      <Masthead />
      <main className="shell page">
        <header className="page-head">
          <p className="k s">
            <b>Shipped</b> · on the App Store now
          </p>
          <h1 className="s" style={{ "--i": 1 } as React.CSSProperties}>
            Eight apps. One builder. On the App Store now.
          </h1>
          <p className="lede s" style={{ "--i": 2 } as React.CSSProperties}>
            Choose an app, watch a short demo, or download it from the App Store.
            The listings are published under Blake Taylor&apos;s developer account.
          </p>
        </header>

        <section className="cards" aria-label="Shipped products">
          {shipped.map((product, index) => (
            <ProductCard key={product.slug} product={product} index={index} placement="shipped" showNotYet />
          ))}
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
