import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { ItsADateCtaBand } from "@/components/its-a-date/ItsADateCta";
import { ITS_A_DATE_PATH } from "@/lib/its-a-date";
import { cities, GROUPS, IDEAS_DESCRIPTION, IDEAS_PATH, IDEAS_TITLE } from "@/lib/its-a-date-ideas";
import { STUDIO_URL } from "@/lib/seo";
import StudioMark from "@/components/brand/StudioMark";

const PAGE = "ideas";
const url = `${STUDIO_URL}${IDEAS_PATH}`;

export const metadata: Metadata = {
  title: { absolute: IDEAS_TITLE },
  description: IDEAS_DESCRIPTION,
  alternates: { canonical: url },
  robots: { index: true, follow: true },
  openGraph: { type: "website", siteName: "It's a Date", url, title: IDEAS_TITLE, description: IDEAS_DESCRIPTION },
  twitter: { card: "summary_large_image", title: IDEAS_TITLE, description: IDEAS_DESCRIPTION },
};

export const viewport: Viewport = { colorScheme: "light", themeColor: "#F6F0E7" };

export default function IdeasIndexPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: IDEAS_TITLE,
    url,
    numberOfItems: cities.length,
    itemListElement: cities.map((city, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: city.title,
      url: `${STUDIO_URL}${city.path}`,
    })),
  };
  return <div className="iad-land">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
    <main>
      <header className="iad-scene iad-scene--hero">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/its-a-date/art/hdr-tonight.webp" width={1200} height={904} alt="A painting of a couple walking a lantern-lit street at night" fetchPriority="high" />
        <div className="iad-scene__text">
          <p className="iad-land__eyebrow"><Link href={ITS_A_DATE_PATH}>It&rsquo;s a Date</Link> &middot; Date ideas</p>
          <h1 className="iad-land__hook">Date ideas in 10 cities, picked for two.</h1>
          <p className="iad-land__line">Cozy, lively, culture, play, outdoors, and free and cheap.</p>
        </div>
      </header>

      <ul className="iad-citygrid">
        {cities.map((city, index) => {
          const group = GROUPS[index % GROUPS.length];
          return <li key={city.slug}>
            <Link className="iad-scene iad-scene--card" href={city.path}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={group.art} width={1200} height={904} alt="" loading="lazy" />
              <span className="iad-scene__text">
                <span className="iad-citygrid__name">{city.name}</span>
                <span className="iad-citygrid__count">{city.count} spots</span>
              </span>
            </Link>
          </li>;
        })}
      </ul>

      <ItsADateCtaBand page={PAGE} />
      <p className="iad-page__studio iad-land__studio"><Link className="iad-studio-link" href="/" aria-label="From Koinophobia Labs, home"><StudioMark size={32} /><span>From Koinophobia Labs</span></Link></p>
    </main>
  </div>;
}
