import type { Metadata } from "next";
import Link from "next/link";
import { CoverHold } from "@/components/dive/Holds";
import Dive from "@/components/dive/Dive";
import Masthead from "@/components/site/Masthead";
import SiteFooter from "@/components/site/SiteFooter";
import { StoreList } from "@/components/namaru/MangaReader";
import { MANGA_PATH, SHINKA_DESCRIPTION, SHINKA_PATH, SHINKA_STORES, SHINKA_VOL2_DESCRIPTION, SHINKA_VOL2_STORES, SHINKA_BOOKS } from "@/lib/manga";
import { STUDIO_URL } from "@/lib/seo";
import "../namaru-masakame/namaru.css";

const title = "SHINKA: Number One Is Dead, Vol. 1";
const description =
  "A full-color manga mystery by Blake Jihad Taylor. At the most expensive school in the world, number one is found dead.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${STUDIO_URL}${SHINKA_PATH}` },
  openGraph: {
    url: `${STUDIO_URL}${SHINKA_PATH}`,
    title: `${title} · a manga by Blake Jihad Taylor`,
    description,
    images: [{ url: "/shinka/cover.webp", width: 900, height: 1350, alt: "SHINKA: Number One Is Dead, Vol. 1 cover" }],
  },
};

export default function ShinkaPage() {
  return (
    <div className="site dv dv--tab namaru">
      <Dive />
      <Masthead current={MANGA_PATH} />
      <main className="shell page">
        <header className="namaru-hero" data-stop="manga">
          <CoverHold title="SHINKA" covers={SHINKA_BOOKS} />
          <div>
            <p className="k s">
              <Link href={MANGA_PATH}>Manga</Link> · Vol. 1 · by Blake Jihad Taylor
            </p>
            <h1 className="s">SHINKA: Number One Is Dead</h1>
            {SHINKA_DESCRIPTION.map((p) => (
              <p key={p.slice(0, 24)} className="lede s">
                {p}
              </p>
            ))}
            <StoreList stores={SHINKA_STORES} />
          </div>
        </header>

        <section id="vol-2" className="namaru-hero namaru-vol2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/shinka/vol2-cover.webp" alt="SHINKA, Vol. 2 cover" width={900} height={1350} className="namaru-cover" loading="lazy" />
          <div>
            <p className="k s">Vol. 2 · Full color</p>
            <h2 className="s">SHINKA, Vol. 2</h2>
            <p className="lede s">{SHINKA_VOL2_DESCRIPTION}</p>
            <StoreList stores={SHINKA_VOL2_STORES} />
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
