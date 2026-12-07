import type { Metadata } from "next";
import Link from "next/link";
import Masthead from "@/components/site/Masthead";
import SiteFooter from "@/components/site/SiteFooter";
import { MANGA, MANGA_PATH } from "@/lib/manga";
import { STUDIO_URL, socialCard } from "@/lib/seo";
import "./manga.css";

const description = "Two manga written by Blake Jihad Taylor: SHINKA, a school mystery, and Namaru Masakame. Both on Amazon Kindle.";

export const metadata: Metadata = {
  title: "Manga",
  description,
  alternates: { canonical: `${STUDIO_URL}${MANGA_PATH}` },
  openGraph: { url: `${STUDIO_URL}${MANGA_PATH}`, title: "Manga · Koinophobia Labs", description, images: [socialCard("Two manga. Written by Blake.", "Manga")] },
};

export default function MangaPage() {
  return (
    <div className="site" data-motion-shell>
      <Masthead />
      <main className="shell page">
        <header className="page-head">
          <p className="k s">
            <b>Manga</b> · on Amazon Kindle
          </p>
          <h1 className="s" style={{ "--i": 1 } as React.CSSProperties}>
            Two manga. Written by Blake.
          </h1>
        </header>

        <section className="manga-grid" aria-label="Manga">
          {MANGA.map((book, index) => {
            const live = book.stores.find((store) => store.url);
            return (
              <article key={book.slug} className="mcard s" style={{ "--i": index } as React.CSSProperties}>
                <Link className="mcard__cover" href={book.href} aria-label={`${book.title}, ${book.volume}`} data-analytics="book_click" data-analytics-label={`${book.slug}_hub`} />
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="mcard__art" src={book.cover} alt={book.coverAlt} width={900} height={1350} loading={index === 0 ? "eager" : "lazy"} decoding="async" />
                <div className="mcard__txt">
                  <span className="pcard__meta">
                    <span className="chip chip--live">{book.volume}</span>
                    <span className="chip">{book.genre}</span>
                  </span>
                  <h2>{book.title}</h2>
                  <p>{book.hook}</p>
                  {book.extra ? <span className="mcard__extra">{book.extra}</span> : null}
                  {live ? (
                    <a className="mcard__buy" href={live.url!} target="_blank" rel="noopener noreferrer" data-analytics="book_click" data-analytics-label={`${book.slug}_kindle`}>
                      {live.name} · {live.format}
                    </a>
                  ) : null}
                </div>
              </article>
            );
          })}
        </section>

        <p className="namaru-credit">Story and every word by Blake Jihad Taylor. Art made with AI image tools from his scripts.</p>
        <SiteFooter />
      </main>
    </div>
  );
}
