import type { Metadata, Viewport } from "next";
import Link from "next/link";
import StudioLink from "@/components/brand/StudioLink";

const contactEmail = "koinophobia999@gmail.com";

export const metadata: Metadata = {
  title: "It's a Date Support",
  description:
    "Help with It's a Date: Date Night Ideas: how plans work, reservations, Plus, pairing with a partner, deleting your data and contact.",
  alternates: { canonical: "/its-a-date/support" },
};

export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: "#F6F0E7",
};

export default function ItsADateSupportPage() {
  return (
    <div className="iad-legal">
      <main className="legal-page">
    <StudioLink />
        <Link className="legal-back" href="/its-a-date">
          ← It’s a Date
        </Link>
        <p className="iad-legal__eyebrow">It’s a Date: Date Night Ideas</p>
        <h1>Support</h1>
        <p className="legal-note">Version 1.0 · iPhone</p>

        <section>
          <h2>Get in touch</h2>
          <p>
            Email <a href={`mailto:${contactEmail}`}>{contactEmail}</a>{" "}with your iPhone model, iOS version and what
            happened. Please don’t send your Apple Account password, payment details or your plans; we never need
            them.
          </p>
        </section>

        <section>
          <h2>How do plans work?</h2>
          <p>
            Pick your vibe, set where you are (approximate location or a typed city or ZIP code) and the app builds a
            plan of one to four stops near you. Slide the vibe bar or swap a stop to change it. The plan is put
            together on your iPhone, and Koi, the on-device learner, gets better at your kind of night as you save,
            heart and finish dates.
          </p>
        </section>

        <section>
          <h2>How do reservations work?</h2>
          <p>
            Reserve opens the venue’s own booking page, such as OpenTable or Resy, or lets you call. Tickets and
            rides open the seller’s or ride service’s own site or app. It’s a Date doesn’t book or
            pay for anything itself, so changes and cancellations go through that venue or service.
          </p>
        </section>

        <section>
          <h2>Plus, cancelling and restoring</h2>
          <p>
            Plus is a subscription or one-time purchase through Apple. To cancel a subscription, open iOS Settings →
            your name → Subscriptions → It’s a Date, at least 24 hours before it renews. To get Plus back on a new
            iPhone with the same Apple Account, tap Restore on the Plus screen. Refunds are handled by Apple at{" "}
            <a href="https://reportaproblem.apple.com">reportaproblem.apple.com</a>.
          </p>
          <p>When you are paired, one Plus purchase covers both partners while you stay paired.</p>
        </section>

        <section>
          <h2>Pairing with a partner</h2>
          <p>
            One of you taps Invite your person and shows a QR code or sends six words. The other scans or types them,
            and both phones show four emoji. If they match, tap They match; if not, tap They don’t match and start
            again. Your
            shared jar, plans, memory cards and photos are then end-to-end encrypted between your two phones. There is
            no account, so a new phone means pairing again from your partner’s phone.
          </p>
          <p>
            To stop sharing, use Leave our book in Settings, or Leave quietly in Privacy, which sends no message. Your
            partner will still notice the book stopped syncing and keeps their own copy of what was already shared.
          </p>
        </section>

        <section>
          <h2>Delete everything</h2>
          <p>
            Privacy → Delete everything removes your jar, plans, memory cards, photos, profiles and what Koi learned
            from this iPhone. If you are paired, it leaves the shared book first. It can’t be undone, so use
            Export everything first if you want a copy.
          </p>
        </section>

        <section>
          <h2>Privacy</h2>
          <p>
            Read the <Link href="/its-a-date/privacy">It’s a Date privacy policy</Link>{" "}for what leaves your phone,
            where it goes and how long it is kept.
          </p>
          <p>It’s a Date · Koinophobia Labs</p>
        </section>
      </main>
    </div>
  );
}
