import type { Metadata } from "next";
import Link from "next/link";
import Masthead from "@/components/site/Masthead";
import SiteFooter from "@/components/site/SiteFooter";
import MangaReader, { StoreList } from "@/components/namaru/MangaReader";
import { MANGA_PATH } from "@/lib/manga";
import { NAMARU_DESCRIPTION, NAMARU_PATH, NAMARU_STORES, NAMARU_VOL2_STORES } from "@/lib/namaru";
import { STUDIO_URL } from "@/lib/seo";
import "./namaru.css";

const title = "Namaru Masakame, Vol. 1";
const description =
  "A manga by Blake Jihad Taylor. He wakes up on a dirt path with no name he trusts and no memory. Read chapters 1 to 3 free.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${STUDIO_URL}${NAMARU_PATH}` },
  openGraph: {
    url: `${STUDIO_URL}${NAMARU_PATH}`,
    title: `${title} · a manga by Blake Jihad Taylor`,
    description,
    images: [{ url: "/namaru/cover.webp", width: 900, height: 1350, alt: "Namaru Masakame, Vol. 1 cover" }],
  },
};

export default function NamaruPage() {
  return (
    <div className="site namaru" data-motion-shell>
      <Masthead current={MANGA_PATH} />
      <main className="shell page">
        <header className="namaru-hero">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/namaru/cover.webp" alt="Namaru Masakame, Vol. 1 cover" width={900} height={1350} className="namaru-cover" />
          <div>
            <p className="k s">
              <Link href={MANGA_PATH}>Manga</Link> · Vol. 1 · by Blake Jihad Taylor
            </p>
            <h1 className="s">Namaru Masakame</h1>
            {NAMARU_DESCRIPTION.map((p) => (
              <p key={p.slice(0, 24)} className="lede s">
                {p}
              </p>
            ))}
            <p className="namaru-free">Read the first three chapters free, right here.</p>
            <StoreList stores={NAMARU_STORES} />
          </div>
        </header>

        <MangaReader stores={NAMARU_STORES} />

        <section id="vol-2" className="namaru-hero namaru-vol2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/namaru/vol2-cover.webp" alt="Namaru Masakame, Vol. 2 cover" width={900} height={1350} className="namaru-cover" loading="lazy" />
          <div>
            <p className="k s">Vol. 2 · Chapters 11 to 20 · Full color</p>
            <h2 className="s">Namaru Masakame, Vol. 2</h2>
            <p className="lede s">Out now on Kindle. The paperback is on its way.</p>
            <StoreList stores={NAMARU_VOL2_STORES} />
          </div>
        </section>

        <p className="namaru-credit">
          Story and every word by Blake Jihad Taylor. Art made with AI image tools from his script.
        </p>
        <SiteFooter />
      </main>
    </div>
  );
}
