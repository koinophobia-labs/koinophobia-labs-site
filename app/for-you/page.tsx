import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import Dive from "@/components/dive/Dive";
import Masthead from "@/components/site/Masthead";
import ServicePayButton from "@/components/site/ServicePayButton";
import SiteFooter from "@/components/site/SiteFooter";
import { LESSON_REFUND, personalOffers, type PersonalOffer } from "@/lib/acquisition/personal-offers";
import { MANGA } from "@/lib/manga";
import { shippedProducts } from "@/lib/products";
import { STUDIO_URL, socialCard } from "@/lib/seo";
import "./for-you.css";

const title = "Got an idea? Let’s make it real.";
const description = "Lessons, one-page websites and small apps for regular people. No business or spec needed.";

export const metadata: Metadata = {
  title: "For you",
  description,
  alternates: { canonical: `${STUDIO_URL}/for-you` },
  openGraph: { url: `${STUDIO_URL}/for-you`, title, description, images: [socialCard(title, "For you")] },
};

const art: Record<PersonalOffer, { src: string; alt: string }[]> = {
  lesson: [{ src: "/blake/portrait-2026-09-14.jpg", alt: "Blake Taylor, who teaches the lesson" }],
  "personal-site": [{ src: "/for-you/site.jpg", alt: "The SHINKA page Blake made for his own manga" }],
  "personal-app": [
    { src: "/way-in/store/1.jpg", alt: "Way In, one of Blake’s own apps" },
    { src: "/forget-about-it/store/1.jpg", alt: "Forget About It, one of Blake’s own apps" },
  ],
};

export default function ForYouPage() {
  return (
    <div className="site dv dv--tab">
      <Dive />
      <Masthead />
      <main className="shell page">
        <header className="page-head">
          <p className="k s"><b>For you</b> · no business needed</p>
          <h1 className="s">{title}</h1>
          <p className="lede s">Learn to build it, or have me build it.</p>
        </header>

        <section className="fy-grid" aria-label="Lessons and builds">
          {(Object.keys(personalOffers) as PersonalOffer[]).map((key) => {
            const offer = personalOffers[key];
            return (
              <article className="fy-card s" key={key}>
                <div className={`fy-art fy-art--${key}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {art[key].map((image) => <img key={image.src} src={image.src} alt={image.alt} decoding="async" />)}
                </div>
                <div className="fy-txt">
                  <span className="k">{offer.short}</span>
                  <h2>{offer.name}</h2>
                  <p>{offer.line}</p>
                  <p className="fy-price"><strong>{offer.price}</strong> {offer.unit}</p>
                  <ul>{offer.gets.map((item) => <li key={item}>{item}</li>)}</ul>
                  {key === "lesson" ? <ServicePayButton source="for-you" path="/api/for-you/lesson/checkout" label="Pay $75 and pick a time" /> : null}
                  {key === "lesson" ? <p className="fy-refund">{LESSON_REFUND}</p> : null}
                  <Link className={key === "lesson" ? "fy-ask" : "btn btn--primary ai"} href={`/start?offer=${key}&src=for-you`} data-analytics="inquiry_start" data-analytics-label={key}>
                    {offer.cta} <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </section>
        <p className="fy-note">For a page or an app, you pay only after we agree on what you’re getting. App Store apps are a <Link href="/work-with-me">bigger build</Link>.</p>

        <section className="sec" aria-labelledby="ready-title">
          <p className="k s">Ready now</p>
          <h2 id="ready-title" className="s">Already made. Yours today.</h2>
          <div className="fy-shelf">
            {shippedProducts.filter((product) => product.appStore).map((product) => (
              <Link key={product.slug} href={product.href} className="fy-app ai">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={`/apps/icons/${product.slug}.webp`} alt="" width={512} height={512} loading="lazy" decoding="async" />
                <span>{product.name}</span>
              </Link>
            ))}
          </div>
          <div className="fy-books">
            {MANGA.map((book) => (
              <Link key={book.slug} href={book.href} className="fy-book ai" data-analytics="book_click" data-analytics-label={`${book.slug}_for_you`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={book.cover} alt={book.coverAlt} width={900} height={1350} loading="lazy" decoding="async" />
                <span>{book.title}</span>
              </Link>
            ))}
          </div>
        </section>
        <SiteFooter />
      </main>
    </div>
  );
}
