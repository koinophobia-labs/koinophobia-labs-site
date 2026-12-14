import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, ArrowUpRight } from "lucide-react";
import Masthead from "@/components/site/Masthead";
import SiteFooter from "@/components/site/SiteFooter";
import { CASE_STUDY_VIDEO_URL, caseStudies, formatDate, getCaseStudy, storeCheckedAt, teaserOf } from "@/lib/case-studies";
import { STUDIO_URL, socialCard } from "@/lib/seo";
import "../case-studies.css";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return caseStudies.map((study) => ({ slug: study.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const study = getCaseStudy(slug);
  if (!study) return {};
  const url = `${STUDIO_URL}/case-studies/${study.slug}`;
  return {
    title: `${study.name} · Case study`,
    description: teaserOf(study),
    alternates: { canonical: url },
    openGraph: { url, title: `${study.name} · Case study · Koinophobia Labs`, images: [socialCard(study.name, "Case study")] },
  };
}

export default async function CaseStudyPage({ params }: Props) {
  const { slug } = await params;
  const study = getCaseStudy(slug);
  if (!study) notFound();
  const index = caseStudies.indexOf(study);
  const next = caseStudies[(index + 1) % caseStudies.length];

  return (
    <div className="site" data-motion-shell>
      <Masthead />
      <main className="shell page">
        <p className="cs-back s">
          <Link href="/case-studies">
            <ArrowLeft size={14} aria-hidden="true" /> All case studies
          </Link>
        </p>

        <header className="cs-head">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="cs-head__icon s" src={`/apps/icons/${study.slug}.webp`} alt={`${study.name} app icon`} width={512} height={512} />
          <div className="page-head">
            <p className="k s">
              <b>Case study</b> · {study.category}
            </p>
            <h1 className="s" style={{ "--i": 1 } as React.CSSProperties}>
              {study.name}
            </h1>
            {study.client ? (
              <p className="cs-client s" style={{ "--i": 2 } as React.CSSProperties}>
                {study.client}
              </p>
            ) : null}
          </div>
        </header>

        <dl className="cs-facts s" style={{ "--i": 2 } as React.CSSProperties}>
          <div>
            <dt>Platforms</dt>
            <dd>{study.platforms}</dd>
          </div>
          <div>
            <dt>On the App Store since</dt>
            <dd>{formatDate(study.firstReleased)}</dd>
          </div>
          <div>
            <dt>Current version</dt>
            <dd>{study.version}</dd>
          </div>
          {study.rating ? (
            <div>
              <dt>Rating</dt>
              <dd>
                {study.rating.average.toFixed(1)} from {study.rating.count} ratings
              </dd>
            </div>
          ) : null}
          <div>
            <dt>Built by</dt>
            <dd>Blake Taylor, solo</dd>
          </div>
        </dl>

        <section className="sec cs-words" aria-labelledby="cs-why">
          <h2 id="cs-why" className="s">
            Why I built it
          </h2>
          <blockquote className="s" style={{ "--i": 1 } as React.CSSProperties}>
            {study.inMyWords.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </blockquote>
          <p className="cs-source s" style={{ "--i": 2 } as React.CSSProperties}>
            In my words, from{" "}
            <a href={CASE_STUDY_VIDEO_URL} target="_blank" rel="noopener noreferrer">
              my first YouTube video <ArrowUpRight size={12} aria-hidden="true" />
            </a>
          </p>
        </section>

        <section className="sec" aria-labelledby="cs-what">
          <h2 id="cs-what" className="s">
            What it does
          </h2>
          <ul className="cs-features">
            {study.whatItDoes.map((feature, i) => (
              <li key={feature.title} className="s" style={{ "--i": i } as React.CSSProperties}>
                <b>{feature.title}</b>
                <span>{feature.body}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="sec glass" aria-label="Get the app">
          <div className="actions s">
            <a className="btn btn--primary" href={study.appStoreUrl} target="_blank" rel="noopener noreferrer">
              View on the App Store <ArrowUpRight size={15} aria-hidden="true" />
            </a>
            {study.pageHref ? (
              <Link className="btn" href={study.pageHref}>
                The {study.name.split(":")[0]} page <ArrowRight size={15} aria-hidden="true" />
              </Link>
            ) : null}
          </div>
          <p className="cs-checked">App Store details checked {formatDate(storeCheckedAt)}.</p>
        </section>

        <p className="cs-next s">
          <Link href={`/case-studies/${next.slug}`}>
            Next: {next.name} <ArrowRight size={14} aria-hidden="true" />
          </Link>
        </p>

        <SiteFooter />
      </main>
    </div>
  );
}
