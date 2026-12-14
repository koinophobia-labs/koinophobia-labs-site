import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import Masthead from "@/components/site/Masthead";
import SiteFooter from "@/components/site/SiteFooter";
import { caseStudies, formatDate, teaserOf } from "@/lib/case-studies";
import { STUDIO_URL, socialCard } from "@/lib/seo";
import "./case-studies.css";

export const metadata: Metadata = {
  title: "Case studies",
  description: `${caseStudies.length} apps on the App Store, built by Blake Taylor at Koinophobia Labs: why each one exists, what it does, and when it shipped.`,
  alternates: { canonical: `${STUDIO_URL}/case-studies` },
  openGraph: {
    url: `${STUDIO_URL}/case-studies`,
    title: "Case studies · Koinophobia Labs",
    images: [socialCard(`${caseStudies.length} apps. One builder.`, "Case studies")],
  },
};

export default function CaseStudiesPage() {
  return (
    <div className="site" data-motion-shell>
      <Masthead />
      <main className="shell page">
        <header className="page-head">
          <p className="k s">
            <b>Case studies</b> · {caseStudies.length} apps on the App Store
          </p>
          <h1 className="s" style={{ "--i": 1 } as React.CSSProperties}>
            {caseStudies.length} apps. One builder.
          </h1>
        </header>

        <section className="cs-grid" aria-label="Case studies">
          {caseStudies.map((study, index) => (
            <Link key={study.slug} href={`/case-studies/${study.slug}`} className="cs-card s" style={{ "--i": index } as React.CSSProperties}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="cs-card__icon" src={`/apps/icons/${study.slug}.webp`} alt="" width={512} height={512} loading="lazy" decoding="async" />
              <span className="cs-card__txt">
                <span className="cs-card__meta">
                  {study.platforms} · since {formatDate(study.firstReleased)}
                </span>
                <h2>{study.name}</h2>
                <span className="cs-card__quote">&ldquo;{teaserOf(study)}&rdquo;</span>
                <span className="cs-card__go">
                  Read the case study <ArrowRight size={14} aria-hidden="true" />
                </span>
              </span>
            </Link>
          ))}
        </section>

        <SiteFooter />
      </main>
    </div>
  );
}
