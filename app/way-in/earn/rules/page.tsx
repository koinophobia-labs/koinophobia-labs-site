import Link from "next/link";
import { DAILY_ADDS, SHARE, TERMS_VERSION } from "@/lib/earn/rules";
import { Shell } from "../Shell";
const pct = Math.round(SHARE.member * 100);
export default function Rules() {
  return <Shell right={<Link href="/way-in/earn">Back</Link>}><section className="earn-narrow earn-rules"><h1>Rules</h1><p className="earn-note">Version {TERMS_VERSION}. Draft, waiting on a lawyer&apos;s review.</p>
    <h2>What this is</h2><ul><li>You sell as an independent seller. You&apos;re not an employee, and there are no set hours.</li><li>It&apos;s free. We never charge you to join, train or get paid.</li><li>We don&apos;t promise any income.</li><li>You must be 18 or older and in the US.</li></ul>
    <h2>Pay</h2><ul><li>You earn {pct}% of each one-time sale made through your payment link.</li><li>It counts once the client&apos;s payment is confirmed. If the client is refunded, that commission is cancelled.</li><li>You can&apos;t earn on your own purchase, and nobody is paid for signing up other sellers.</li><li>You&apos;re responsible for your own taxes. We may need tax forms before we can pay you.</li></ul>
    <h2>Contacting businesses</h2><ul><li>One person, one call at a time, from your own phone. No autodialers, recordings or bulk messages.</li><li>Call between 8 AM and 9 PM where the business is.</li><li>Text or email only after the owner says yes.</li><li>If someone says stop, stop. Mark them Do not contact and never reach out again.</li><li>Follow the do-not-call and messaging laws where you and the business are.</li><li>Up to {DAILY_ADDS} new businesses a day.</li></ul>
    <h2>Being honest</h2><ul><li>Say your name, and that you&apos;re an independent seller with Way In.</li><li>You don&apos;t have to bring up Koinophobia Labs. If someone asks who does the work or who charges them, tell them the truth.</li><li>Only describe a problem you saw yourself. Never promise customers, rankings or money.</li><li>Never take card numbers, cash or passwords. Clients pay on our secure page.</li><li>Prices are fixed. Blake confirms the work with each client.</li></ul>
    <h2>Ending it</h2><p>You can stop any time. We can pause or remove an account that breaks these rules. You keep what you already earned on real sales.</p>
  </section></Shell>;
}
