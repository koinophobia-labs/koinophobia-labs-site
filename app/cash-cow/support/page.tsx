import type { Metadata } from "next";
import Link from "next/link";
import StudioLink from "@/components/brand/StudioLink";

export const metadata: Metadata = {
  title: "Cash Cow Support",
  description: "Help with Cash Cow: Dairy Empire purchases, card pack odds, iCloud backup, reminders and progress.",
  alternates: { canonical: "/cash-cow/support" },
};

export default function SupportPage() {
  return <main className="legal-page">
    <StudioLink />
    <Link className="legal-back" href="/">← Koinophobia Labs</Link>
    <p className="kicker kicker-orange">Cash Cow: Dairy Empire</p>
    <h1>Support</h1>
    <p className="legal-note">Version 1.0 · iPhone and iPad · Rated 13+</p>
    <section><h2>Get in touch</h2><p>Email <a href="mailto:koinophobia999@gmail.com">koinophobia999@gmail.com</a> with your device model, iOS version and what happened. You do not need to send your Apple Account password or payment details; we never ask for them.</p></section>
    <section><h2>Purchases</h2><p>Cow Coins, packs, tickets and permanent items are bought through Apple. Buying coins does not open a pack. Permanent items can be restored on the same Apple Account with Restore Purchases, which checks them with Apple. Refund requests go to Apple at <a href="https://reportaproblem.apple.com">reportaproblem.apple.com</a>.</p></section>
    <section><h2>Card pack odds</h2><p>Card packs contain random cows. The odds for every rarity are shown in the app before you spend coins or money, and some bundles show a guaranteed minimum. Repeats are never wasted: they add Bonds, then Cowbells.</p></section>
    <section><h2>Progress and iCloud backup</h2><p>Your farm is saved on your device. If you are signed in to iCloud, progress also backs up to your own iCloud key-value storage so it can return on a new device with the same Apple Account. Koinophobia Labs has no server copy. If iCloud reports its storage limit was reached, your local progress is kept; keep that device until backup can resume.</p></section>
    <section><h2>Reminders</h2><p>Farm reminders are optional local notifications scheduled on your device. Turn them off in the app or in iOS Settings → Notifications → Cash Cow.</p></section>
    <section><h2>Privacy</h2><p>Read the <Link href="/cash-cow/privacy">Cash Cow privacy policy</Link>. Cash Cow has no account, analytics, ads or tracking.</p></section>
  </main>;
}
