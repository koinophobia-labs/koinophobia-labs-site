import type { Metadata } from "next";
import Link from "next/link";
import Masthead from "@/components/site/Masthead";
import SiteFooter from "@/components/site/SiteFooter";
import { cashCowPurchases, cashCowScreens } from "@/lib/products";
import { cashCowRelease } from "@/lib/releases";
import { STUDIO_URL } from "@/lib/seo";
import "./cash-cow.css";

const title = "Cash Cow: Dairy Empire";
const description =
  "A warm farm game for iPhone and iPad from Koinophobia Labs. Collect 34 cows with personality, run a little dairy, and take your best cow to the county fair.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${STUDIO_URL}/cash-cow` },
  openGraph: {
    url: `${STUDIO_URL}/cash-cow`,
    title: `${title} · Koinophobia Labs`,
    description,
    images: [{ url: "/apps/cash-cow/v1-shot-1.webp", width: 600, height: 1304, alt: cashCowScreens[0].alt }],
  },
};

const features = [
  { title: "A herd of your own", body: "34 special cows across four collections and six breeding families. Train their talents, breed the cows you own and fill the Cow book." },
  { title: "The Clover County Fair", body: "Bring your best cow to the fair and meet each challenge for farm cash and reward tickets. No online competition, no login." },
  { title: "A dairy that keeps working", body: "Upgrade the dairy, dress your cows up, and earn farm cash while you are away for up to 8 hours. Then start again in a new valley with Heritage." },
  { title: "Odds before you buy", body: "Every pack holds 3 cow cards: Common 69%, Rare 25%, Epic 5%, Mystic 1%. The odds are in the shop before you spend anything, and repeats are never wasted." },
];

export default function CashCowPage() {
  return (
    <div className="site cash-cow" data-motion-shell>
      <Masthead />
      <main className="shell page">
        <header className="cc-hero">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/apps/icons/cash-cow.webp" alt="Cash Cow app icon" width={512} height={512} className="cc-icon" />
          <div>
            <p className="k s">
              <b>Game</b> · iPhone and iPad · Rated 13+
            </p>
            <h1 className="s">Cash Cow: Dairy Empire</h1>
            <p className="lede s">Start with one field. Grow a dairy full of character.</p>
            <a className="btn cc-store" href={cashCowRelease.url} target="_blank" rel="noopener noreferrer" aria-label="Download Cash Cow on the App Store">
              Free on the App Store
            </a>
          </div>
        </header>

        <section aria-label="Screens from the app" className="cc-shots">
          {cashCowScreens.map((shot) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={shot.src} src={shot.src} alt={shot.alt} width={600} height={1304} loading="lazy" decoding="async" />
          ))}
        </section>

        <section aria-labelledby="cc-features" className="cc-features">
          <h2 id="cc-features" className="s">Welcome to Clover County.</h2>
          <div className="cc-grid">
            {features.map((f) => (
              <article key={f.title}>
                <h3>{f.title}</h3>
                <p>{f.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="pricing" className="cc-pricing">
          <h2 id="pricing" className="s">Free to play</h2>
          <p>
            Two collections open with farm cash you earn in the game. Two open with Cow Coins, which you can buy.
            Buying coins does not open a pack. Prices from the App Store listing:
          </p>
          <ul>
            {cashCowPurchases.map((p) => (
              <li key={p.name}>
                <span>{p.name}</span> <b>${p.amount}</b>
              </li>
            ))}
          </ul>
          <p className="cc-links">
            <Link href="/cash-cow/support">Support</Link> · <Link href="/cash-cow/privacy">Privacy: no account, analytics, ads or tracking</Link>
          </p>
        </section>
        <SiteFooter />
      </main>
    </div>
  );
}
