import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import Dive from "@/components/dive/Dive";
import Masthead from "@/components/site/Masthead";
import SiteFooter from "@/components/site/SiteFooter";
import { MANGA, MANGA_PATH, SHINKA_BOOKS } from "@/lib/manga";
import { STUDIO_URL, socialCard } from "@/lib/seo";
import VolTwo from "@/components/namaru/VolTwo";
import { BookHold, CoverHold } from "@/components/dive/Holds";
import { BOOK_PAGES } from "@/lib/dive";
import { NAMARU_PAGES } from "@/lib/namaru";

const description = "Two manga written by Blake Jihad Taylor: SHINKA, a school mystery, and Namaru Masakame. Both on Amazon Kindle.";

export const metadata: Metadata = {
  title: "Manga",
  description,
  alternates: { canonical: `${STUDIO_URL}${MANGA_PATH}` },
  openGraph: { url: `${STUDIO_URL}${MANGA_PATH}`, title: "Manga · Koinophobia Labs", description, images: [socialCard("Two manga. Written by Blake.", "Manga")] },
};

function Books({ slug }: { slug: (typeof MANGA)[number]["slug"] }) {
  return slug === "namaru"
    ? <BookHold title="Namaru Masakame, Vol. 1" cover="/namaru/cover.webp" back="/namaru/back.webp" spine="/namaru/spine.webp" pages={NAMARU_PAGES.slice(0, BOOK_PAGES).map((p) => p.src)} />
    : <CoverHold title="SHINKA" covers={SHINKA_BOOKS} />;
}

export default function MangaPage() {
  return (
    <div className="site dv dv--tab">
      <Dive />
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

        <section data-stop="manga" aria-label="Manga">
          {MANGA.map((book, index) => {
            const live = book.stores.find((store) => store.url);
            return (
              <article key={book.slug} className={`dv__book${index % 2 ? "" : " dv__book--flip"}`}>
                {index % 2 ? <Books slug={book.slug} /> : null}
                <div className="dv__copy">
                  <p className="dv__kicker">{book.volume} · {book.genre}</p>
                  <h2>{book.title}</h2>
                  <p>{book.hook}</p>
                  <div className="dv__actions">
                    <Link className="btn btn--primary ai" href={book.href} data-analytics="book_click" data-analytics-label={`${book.slug}_hub`}>{book.extra ?? "See SHINKA"}</Link>
                    {live ? (
                      <a className="dv__more" href={live.url!} target="_blank" rel="noopener noreferrer" data-analytics="book_click" data-analytics-label={`${book.slug}_kindle`}>
                        {live.name} · {live.format} <ArrowUpRight size={15} aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>
                  {book.slug === "namaru" ? <VolTwo /> : null}
                </div>
                {index % 2 ? null : <Books slug={book.slug} />}
              </article>
            );
          })}
        </section>

        <p className="dv__fine">Story and every word by Blake Jihad Taylor. Art made with AI image tools from his scripts.</p>
        <SiteFooter />
      </main>
    </div>
  );
}
