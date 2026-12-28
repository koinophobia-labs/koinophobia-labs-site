import Link from "next/link";
import { OFFERS, SHARE, split, usd } from "@/lib/earn/rules";
import { Shell } from "./Shell";
import { ApplyForm } from "./ApplyForm";
const pct = Math.round(SHARE.member * 100);
export default async function Earn({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const from = (await searchParams).from === "messiah" ? "messiah" : "";
  return <Shell right={<Link href="/way-in/earn/sign-in">Sign in</Link>}>
    <section className="earn-hero">
      <div><p className="eyebrow">Way In · Earn</p><h1>Real work.<br />{pct}% of every sale.</h1>
        <p>Find a business with a broken website. Show the owner. We fix it, you get paid.</p>
        <a className="earn-button" href="#apply">Apply free</a></div>
      <div className="earn-tickets">{Object.entries(OFFERS).map(([id, o]) => <article className="earn-ticket" key={id}>
        <span>{o.name} · {usd(o.cents).replace(".00", "")}</span><strong>{usd(split(o.cents, false).member)}</strong><span>yours per sale</span><p>{o.line}</p></article>)}</div>
    </section>
    <section className="earn-band"><ol className="earn-steps">
      <li><b>Learn</b><span>A short practice call, right in your browser.</span></li>
      <li><b>Find</b><span>Spot one thing that&apos;s really broken.</span></li>
      <li><b>Show</b><span>Call from your own phone. The script is ready.</span></li>
      <li><b>Get paid</b><span>After the client&apos;s payment clears.</span></li></ol></section>
    <section className="earn-band earn-two">
      <div><h2>The straight talk</h2><ul className="earn-plain"><li>Free to join. Always.</li><li>Commission only. This is not a job.</li><li>No sale, no pay. Some people won&apos;t sell anything.</li><li>You&apos;re never paid for signing people up.</li><li>Your real sales can go on your resume.</li></ul></div>
      <div id="apply"><h2>Apply</h2><ApplyForm from={from} /></div>
    </section>
  </Shell>;
}
