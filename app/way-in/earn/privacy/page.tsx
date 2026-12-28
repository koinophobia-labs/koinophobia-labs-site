import Link from "next/link";
import { Shell } from "../Shell";
export default function Privacy() {
  const mail = <a href="mailto:blake@koinophobialabs.com">blake@koinophobialabs.com</a>;
  return <Shell right={<Link href="/way-in/earn">Back</Link>}><section className="earn-narrow earn-rules"><h1>Privacy for sellers</h1><p className="earn-note">This covers selling through Way In. The app has <Link href="/way-in/privacy">its own policy</Link>, and nothing from your app is shared with this desk.</p>
    <h2>If you sell</h2><ul><li>We keep your name, email, city, why you applied, and who sent you if you came through a partner link.</li><li>We keep the businesses you add, your notes on them, your sales and what you&apos;ve been paid.</li><li>Blake sees your application and sales. Other sellers can&apos;t see your desk.</li><li>A sign-in cookie keeps you signed in for 7 days. We use your internet address to limit repeated tries.</li></ul>
    <h2>If a seller added your business</h2><ul><li>We keep the business name, website, phone or email, and the website problem the seller saw.</li><li>Tell the seller to stop, or email {mail}, and we&apos;ll mark the business Do not contact.</li><li>We keep that mark, with the phone, email or website it covers, so nobody adds the business again.</li></ul>
    <h2>If you buy</h2><ul><li>Stripe handles your card. We never see the full number.</li><li>We keep your name, email, what you bought and the details of the job.</li><li>The seller sees that the sale happened and what they earned. They don&apos;t see your payment details.</li></ul>
    <h2>Who helps us run it</h2><p>Vercel hosts the site, Stripe takes payments and Resend sends email. We don&apos;t sell this information.</p>
    <h2>See it, fix it or delete it</h2><p>Email {mail}. We may need to keep payment records, and the Do not contact mark, after a deletion.</p>
  </section></Shell>;
}
