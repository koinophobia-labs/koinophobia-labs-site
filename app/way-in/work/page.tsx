import type { Metadata } from "next";
import { notFound } from "next/navigation";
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
    <h2 id="rules">Rules</h2><p className="earn-note">Trial rules. If they change, we&apos;ll show you the new ones here.</p>
    <ul>
      <li>You get {pct}% of what they pay when you close the deal, after the payment clears. Closing means they said yes to you, filled in your link, and paid.</li>
      <li>If Blake or his partner has to do the selling, that one doesn&apos;t pay you. Blake writing the exact price for a deal you closed still counts as yours.</li>
      <li>Monthly care plans don&apos;t count.</li>
      <li>If they&apos;re refunded, that {pct}% is cancelled.</li>
      <li>The first person to bring someone in gets the credit. It doesn&apos;t pay if we already knew them, or for your own purchase.</li>
      <li>Message people you know, one at a time. Don&apos;t know anyone? Take a lead in the app and call them by hand, 8 AM to 9 PM their time. Text or email a lead only after they say you can. No bulk messages, autodialers or recorded calls. If someone says stop, mark it and don&apos;t contact them again.</li>
      <li>Send the message as written. It tells them you get paid. Only give the prices and answers in the app. Don&apos;t promise a discount, a date or a result.</li>
      <li>Up to {DAILY_LINKS} links a day. A link works for {LINK_DAYS} days.</li>
      <li>You must be 18 or older and in the US.</li>
      <li>This is commission work, not a job with a wage. It&apos;s free to join, and we don&apos;t promise any income.</li>
      <li>We pay once a month, for payments that have cleared. You pay your own taxes. We may need a tax form before we can pay you.</li>
      <li>Nobody is paid for signing up other people.</li>
      <li>You can stop any time. We can pause an account that breaks these rules. You keep what you already earned.</li>
    </ul>
    <h2 id="board">Job board rules</h2><p className="earn-note">Trial rules. If they change, we&apos;ll show you the new ones here.</p>
    <ul>
      <li>Businesses post real work with real pay. Every post shows what it pays, and Blake checks it before it opens.</li>
      <li>Way In only connects people. The business and the person agree on the work and the payment themselves. We don&apos;t hire, pay or guarantee anyone.</li>
      <li>Never pay to get a job, and never send money, gift cards or bank details to someone you met here.</li>
      <li>Phone numbers and emails stay hidden until both sides tap Share contact.</li>
      <li>No scams, harassment, sexual content, hate or illegal work. No turning people away for their race, religion, sex, age, disability or background.</li>
      <li>Every job and conversation has Report and Block. We read reports and remove what breaks these rules.</li>
      <li>When someone reports a conversation, Blake can read it. Otherwise nobody else on the team opens your messages.</li>
      <li>You must be 18 or older and in the US. You can delete your account and everything you posted in the app.</li>
    </ul>
  </section></Shell>;
}
