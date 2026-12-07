import type { Metadata } from "next";
import Link from "next/link";
import StudioLink from "@/components/brand/StudioLink";

export const metadata: Metadata = {
  title: "Cash Cow Privacy Policy",
  description: "How Cash Cow: Dairy Empire version 1.0 handles game progress, iCloud backup, purchases, reminders and support email.",
  alternates: { canonical: "/cash-cow/privacy" },
};

export default function PrivacyPage() {
  return <main className="legal-page">
    <StudioLink />
    <Link className="legal-back" href="/cash-cow/support">← Cash Cow support</Link>
    <p className="kicker kicker-orange">Cash Cow: Dairy Empire</p>
    <h1>Privacy Policy</h1>
    <p className="legal-note">Effective December 2, 2026 · Cash Cow version 1.0</p>
    <section><h2>We do not collect your data</h2><p>Cash Cow is a farm and card-collecting game from Koinophobia Labs. It requires no account and does not ask for your name, email address, contacts, location, camera, microphone or photos. Koinophobia Labs does not receive your game data.</p></section>
    <section><h2>No analytics, advertising or tracking</h2><p>Cash Cow contains no analytics, advertising or tracking SDKs and does not track you across apps or websites. Apple may process App Store, TestFlight or crash diagnostics under Apple’s own policies and your settings.</p></section>
    <section><h2>Game progress and iCloud</h2><p>Your farm, herd, cards and settings are stored on your device. If you are signed in to iCloud, the app also saves a backup to your own iCloud key-value storage, which Apple holds under your Apple Account. Koinophobia Labs cannot access it and runs no game server.</p></section>
    <section><h2>Purchases</h2><p>In-app purchases are processed by Apple. The app receives a confirmation of what was bought so it can deliver the item; it never receives your payment details. Card pack odds are shown before every purchase.</p></section>
    <section><h2>Notifications</h2><p>Reminders are local notifications created on your device after you allow them. They are not sent from a server.</p></section>
    <section><h2>Deleting your data</h2><p>Deleting the app removes the progress stored on your device. The iCloud backup can be removed in iOS Settings under your Apple Account → iCloud → Manage Storage.</p></section>
    <section><h2>This website and support</h2><p>These pages are hosted by Vercel, which processes technical request information such as IP address and browser details to deliver them, and the site uses Vercel Web Analytics. See the <Link href="/privacy">website privacy policy</Link>. If you email support, we receive your email address and what you include so we can respond; Gmail processes those messages. You may ask us to delete that correspondence.</p></section>
    <section><h2>Age</h2><p>Cash Cow is rated 13+ and is not directed to children under 13. If a child under 13 has emailed us, a parent or guardian may contact us to have that correspondence deleted.</p></section>
    <section><h2>Questions and changes</h2><p>Contact <a href="mailto:koinophobia999@gmail.com">koinophobia999@gmail.com</a>. We will update this policy if the app’s practices change; the effective date identifies this version.</p><p>Cash Cow · Koinophobia Labs</p></section>
  </main>;
}
