import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ItsADateCtaBand } from "@/components/its-a-date/ItsADateCta";
import { ITS_A_DATE_PATH, withUtm } from "@/lib/its-a-date";
import { cities, cityBySlug, IDEAS_PATH } from "@/lib/its-a-date-ideas";
import { STUDIO_URL } from "@/lib/seo";
import StudioMark from "@/components/brand/StudioMark";

// Every city is built from the spot JSON at build time; unknown cities 404.
export const dynamicParams = false;

export function generateStaticParams() {
  return cities.map((city) => ({ city: city.slug }));
}

type Props = { params: Promise<{ city: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const city = cityBySlug((await params).city);
  if (!city) return {};
  const url = `${STUDIO_URL}${city.path}`;
  return {
    title: { absolute: city.title },
    description: city.description,
    alternates: { canonical: url },
    robots: { index: true, follow: true },
    openGraph: { type: "website", siteName: "It's a Date", url, title: city.title, description: city.description },
    twitter: { card: "summary_large_image", title: city.title, description: city.description },
  };
}

export const viewport: Viewport = { colorScheme: "light", themeColor: "#F6F0E7" };

export default async function CityIdeasPage({ params }: Props) {
  const city = cityBySlug((await params).city);
  if (!city) notFound();
  const page = `ideas-${city.slug}`;
  const url = `${STUDIO_URL}${city.path}`;
  const all = city.groups.flatMap((entry) => entry.spots);
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: city.title,
    description: city.description,
    url,
    numberOfItems: all.length,
    itemListElement: all.map((spot, index) => ({
      "@type": "ListItem",
      position: index + 1,
      item: {
        "@type": "Place",
        name: spot.name,
        description: spot.why,
        address: { "@type": "PostalAddress", addressLocality: spot.area, addressRegion: city.name, addressCountry: "US" },
        ...(spot.venueUrl ? { url: spot.venueUrl } : {}),
      },
    })),
  };

  return <div className="iad-land">
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
    <main>
      <header className="iad-scene iad-scene--hero iad-scene--short">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/its-a-date/art/mode-first-date.webp" width={1200} height={904} alt="" fetchPriority="high" />
        <div className="iad-scene__text">
          <p className="iad-land__eyebrow">
            <Link href={ITS_A_DATE_PATH}>It&rsquo;s a Date</Link> &middot; <Link href={IDEAS_PATH}>Date ideas</Link>
          </p>
          <h1 className="iad-land__hook iad-land__hook--city">{city.title}</h1>
          <p className="iad-land__line">{city.line}</p>
        </div>
      </header>

      <nav className="iad-vibenav" aria-label="Jump to a vibe">
        {city.groups.map(({ group, spots }) => <a key={group.id} href={`#${group.id}`}>{group.title} <span>{spots.length}</span></a>)}
      </nav>

      {city.groups.map(({ group, spots }) => (
        <section key={group.id} id={group.id} className="iad-vibe" aria-labelledby={`${group.id}-title`}>
          <div className="iad-scene iad-scene--band">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={group.art} width={1200} height={904} alt={group.alt} loading="lazy" />
            <div className="iad-scene__text">
              <h2 id={`${group.id}-title`}>{group.title}</h2>
              <p className="iad-land__line">{group.blurb}</p>
            </div>
          </div>
          <ul className="iad-spots">
            {spots.map((spot) => (
              <li key={spot.id} className="iad-spot">
                <h3 className="iad-spot__name">
                  {spot.venueUrl
                    ? <a href={withUtm(spot.venueUrl, page, "its-a-date-ideas")} rel="noopener">{spot.name}</a>
                    : spot.name}
                </h3>
                <p className="iad-spot__why">{spot.why}</p>
                <p className="iad-spot__meta">
                  <span>{spot.area}</span>
                  <span aria-label={`Price: ${spot.priceLabel}`}>{spot.priceLabel}</span>
                  {spot.blackOwned ? <span className="iad-spot__badge">Black-owned</span> : null}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <p className="iad-ideas__note">Picked by the It&rsquo;s a Date team and checked {city.checked}. Places change, so check hours before you go.</p>
      <ItsADateCtaBand page={page} title={`Plan your next ${city.name} date.`} />
      <p className="iad-page__studio iad-land__studio"><Link className="iad-studio-link" href="/" aria-label="From Koinophobia Labs, home"><StudioMark size={32} /><span>From Koinophobia Labs</span></Link></p>
    </main>
  </div>;
}
