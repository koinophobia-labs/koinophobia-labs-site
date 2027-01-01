import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { termsPart } from "@/lib/terms";
import { DAILY_LINKS, JOBS, LINK_DAYS, RATE_BPS, share, usd } from "@/lib/work/catalog";
import { workEnabled } from "@/lib/work/web";
import { Shell } from "../earn/Shell";
import "@/components/apps/app-home.css";
import "../earn/earn.css";
export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Earn with Way In", description: "Sell an app or a website to someone you know and get 20% of what they pay.", robots: { index: false, follow: false } };
const pct = RATE_BPS / 100;
export default async function Work({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  if (!workEnabled()) notFound();
  const invited = (await searchParams).from === "messiah";
  return <Shell pay intro><section className="earn-narrow earn-rules">
    <h1>Close a deal. Get {pct}%.</h1>
    <p className="earn-lead">You find them and get the yes. Blake does the work. The app gives you the prices, the words and a link they can pay on.</p>
    {invited && <p className="earn-card">Messiah sent you. When you join, type <strong>messiah</strong> as your invite code.</p>}
    <a className="earn-button" href="https://apps.apple.com/us/app/way-in-resume-job-search/id6807942376">Get Way In for iPhone</a>
    <h2>What you can sell</h2>
    <div className="earn-jobs">{JOBS.map(j => <div className="earn-card" key={j.id}><h3>{j.title}</h3><p>{j.look}.</p><p><strong>{`They pay from ${usd(j.from)}. You get ${usd(share(j.from))} or more.`}</strong></p></div>)}</div>
    <h2 id="rules">Terms for sellers</h2>{termsPart("sellers").map(p => <p key={p} style={{ marginTop: 14 }}>{p}</p>)}
    <p style={{ marginTop: 14 }}>You can make up to {DAILY_LINKS} links a day, and each one works for {LINK_DAYS} days. Call leads by hand, 8 AM to 9 PM their time. Text or email a lead only after they say you can.</p>
    <h2 id="board">Terms for the job board</h2>{termsPart("job-board").map(p => <p key={p} style={{ marginTop: 14 }}>{p}</p>)}
    <p style={{ marginTop: 14 }}>These are part of the full <Link href="/terms">Terms and Conditions</Link>.</p>
  </section></Shell>;
}
