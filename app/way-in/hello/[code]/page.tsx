import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hostedPreview, teamDatabase } from "@/lib/team/db";
import { JOBS, RATE_BPS, usd } from "@/lib/work/catalog";
import { openIntro } from "@/lib/work/store";
import { workEnabled } from "@/lib/work/web";
import { Shell } from "../../earn/Shell";
import { HelloForm } from "./HelloForm";
import "@/components/apps/app-home.css";
import "../../earn/earn.css";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Your price · Way In", robots: { index: false, follow: false, noarchive: true }, referrer: "no-referrer" };
export default async function Hello({ params }: { params: Promise<{ code: string }> }) {
  if (!workEnabled()) notFound();
  const { code } = await params;
  // Made-up data, never in production.
  const demo = process.env.VERCEL_ENV !== "production" ? JOBS.find(j => code === `demo-${j.id}`) : undefined;
  const intro = demo ? { from: "Sample", job: demo, answered: false, paid: false, offers: [] } : hostedPreview() ? null : await openIntro(teamDatabase(), code);
  if (!intro) return <Shell pay intro><section className="earn-narrow"><h1>This link has expired.</h1><p>Ask your friend for a new one, or email <a href="mailto:blake@koinophobialabs.com">blake@koinophobialabs.com</a>.</p></section></Shell>;
  if (intro.paid) return <Shell pay intro><section className="earn-narrow"><h1>Paid. Thank you.</h1><p>Blake will reach out within one business day to start.</p></section></Shell>;
  if (intro.offers.length) return <Shell pay intro><section className="earn-narrow earn-hello"><h1>Blake has it. Ready to start?</h1><p className="earn-lead">Pay now, or wait and he&apos;ll contact you first.</p>
    <div className="earn-jobs">{intro.offers.map(o => <form className="earn-card" key={o.pay} method="post" action={`/api/way-in-pay/${encodeURIComponent(code)}?offer=${o.pay}`}><h2>{o.name}</h2><p>{o.gets}</p><p>{o.when}</p><p className="earn-go"><button className="earn-button" type="submit">Pay {usd(o.price)}</button></p></form>)}</div>
    <p className="earn-note">Stripe handles the payment. Koinophobia Labs, Blake&apos;s company, does the work. {intro.from} earns {RATE_BPS / 100}% of what you pay. It doesn&apos;t raise your price.</p></section></Shell>;
  if (intro.answered) return <Shell pay intro><section className="earn-narrow"><h1>Blake has it.</h1><p>He&apos;ll contact you himself. You don&apos;t need to do anything else.</p></section></Shell>;
  const { job, from } = intro;
  return <Shell pay intro><section className="earn-narrow earn-hello">
    <p className="eyebrow">{from} sent you this</p><h1>{job.hello}</h1>
    <p className="earn-lead">{job.sells}. {job.offers.every(o => o.exact) ? "Fixed prices. Nothing is owed until you choose one." : "Tell Blake what you need. Where the price says from, he puts the exact number in writing before anything starts."}</p>
    <ul className="earn-prices">{job.offers.map(o => <li key={o.name}><strong>{o.name}: {o.exact ? "" : "from "}{usd(o.price)}</strong><br />{o.gets}</li>)}</ul>
    <HelloForm code={code} ask={job.ask} needsSite={job.needsSite} business={job.id === "new-website"} demo={!!demo} payNow={job.offers.some(o => o.pay)} />
    <p className="earn-note">Way In is run by Koinophobia Labs, Blake&apos;s company, which does the work. {from} earns {RATE_BPS / 100}% of what you pay if you hire us. It doesn&apos;t raise your price. We use your details to answer you, and {from} only sees how far along it is. <a href="/way-in/privacy">Privacy</a></p>
  </section></Shell>;
}
