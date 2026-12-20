import type { Metadata } from "next";
import Masthead from "@/components/site/Masthead";
import SiteFooter from "@/components/site/SiteFooter";
import BetaForm from "@/components/martial-god/BetaForm";
import { MARTIAL_GOD_BETA_PATH } from "@/lib/martial-god-beta";
import { STUDIO_URL } from "@/lib/seo";
import "./beta.css";

const title = "Path of the Martial God: multiplayer beta";
const description =
  "A fighting game by Blake Jihad Taylor, built around defense. Sign up to try the multiplayer beta on PC or PlayStation.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: `${STUDIO_URL}${MARTIAL_GOD_BETA_PATH}` },
  openGraph: {
    url: `${STUDIO_URL}${MARTIAL_GOD_BETA_PATH}`,
    title,
    description,
    images: [{ url: "/martial-god/title.webp", width: 1600, height: 900, alt: "Path of the Martial God title screen" }],
  },
};

const VIDEO = "https://youtu.be/G2G3EdvSfhM";

export default function MartialGodBetaPage() {
  return (
    <div className="site potmg" data-motion-shell>
      <Masthead />
      <main>
        <section className="potmg-hero">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/martial-god/hero-fighter.webp" alt="A fighter from Path of the Martial God in guard in front of a red sun" width={1600} height={1500} className="potmg-hero-art" />
          <div className="shell potmg-hero-copy">
            <p className="potmg-kicker">Multiplayer beta · PC and PlayStation</p>
            <h1>Path of the Martial God</h1>
            <p className="potmg-quote">&ldquo;I&rsquo;m looking for beta users that want to try out Path of the Martial God&rsquo;s multiplayer.&rdquo;</p>
          </div>
        </section>

        <section className="shell potmg-body">
          <div className="potmg-about">
            <p className="potmg-quote-sm">&ldquo;The storyline is built around you learning the difference between a fighter and a martial artist.&rdquo;</p>
            <p className="potmg-quote-sm">&ldquo;The combat system is built around defense&hellip; while still giving that anime and old school vibe that we used to get from Street Fighter and Mortal Kombat.&rdquo;</p>
            <p className="potmg-by">— Blake Jihad Taylor, <a href={VIDEO} target="_blank" rel="noreferrer">from the video</a></p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/martial-god/lineup.webp" alt="Five fighters from the game in different colored uniforms" width={1600} height={900} loading="lazy" className="potmg-shot" />
          </div>
          <div className="potmg-card">
            <h2>Join the beta</h2>
            <BetaForm />
          </div>
        </section>

        <section className="shell potmg-strip">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/martial-god/tam-turnaround.webp" alt="Tam, a fighter from the game, shown from the side, front and back" width={1600} height={942} loading="lazy" className="potmg-shot" />
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
