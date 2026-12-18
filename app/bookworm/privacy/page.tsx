import type { Metadata } from "next";
import Link from "next/link";
import StudioLink from "@/components/brand/StudioLink";

const contactEmail = "koinophobia999@gmail.com";

export const metadata: Metadata = {
  title: "Bookworm Privacy Policy",
  description:
    "How Bookworm Writing Tutor for iPhone, iPad and Mac handles your writing, on-device AI, purchases, exports and support messages.",
  alternates: { canonical: "/bookworm/privacy" },
};

// Approved copy: HQ projects/book-assistant/privacy-policy-draft.md (D-0317, M-0038 O5).
export default function BookwormPrivacyPage() {
  return (
    <main className="legal-page">
      <StudioLink />
      <Link className="legal-back" href="/">
        ← Koinophobia Labs
      </Link>
      <p className="kicker kicker-orange">Bookworm Writing Tutor</p>
      <h1>Privacy Policy</h1>
      <p className="legal-note">Effective December 17, 2026</p>
      <p>
        Bookworm is a book-writing app from Koinophobia Labs for iPhone, iPad and Mac, with no account or
        sign-in.
      </p>

      <section>
        <h2>Your writing stays on your device</h2>
        <p>
          Your projects live in Bookworm’s private storage on your device. That includes captured thoughts,
          filed passages, your script, drafts, notes and project settings. Bookworm does not upload them to
          Koinophobia Labs or anyone else, and it contains no analytics, advertising or tracking code.
        </p>
      </section>

      <section>
        <h2>AI features run on your device</h2>
        <p>
          Bookworm Pro’s AI features run on Apple Intelligence’s on-device model: the interview, review notes,
          filing suggestions, slip checks and reference drafts. Your text is processed on your device and is not
          sent to Koinophobia Labs or an AI service. These features need a device with Apple Intelligence
          available.
        </p>
      </section>

      <section>
        <h2>Backups</h2>
        <p>
          If you back up your device with iCloud Backup or to your computer, Apple’s backup may include
          Bookworm’s storage, under Apple’s terms. Bookworm does not run any backup or sync service of its own.
        </p>
      </section>

      <section>
        <h2>Exports and sharing</h2>
        <p>
          When you export a manuscript or proof report, Bookworm hands the file to the share sheet. It goes only
          where you choose to send it.
        </p>
      </section>

      <section>
        <h2>Purchases</h2>
        <p>
          Bookworm Pro is sold through the App Store. Apple handles payment, and we never see your payment
          details. To unlock Pro, Bookworm checks your verified App Store purchase status on your device. You can
          manage or cancel a subscription in your Apple account settings.
        </p>
      </section>

      <section>
        <h2>Crash reports</h2>
        <p>
          If you choose to share analytics with app developers in your device settings, Apple may give us
          anonymized crash reports. We use them only to fix problems.
        </p>
      </section>

      <section>
        <h2>What we collect</h2>
        <p>
          Nothing. Bookworm does not collect personal data, and Koinophobia Labs has no copy of your writing.
        </p>
      </section>

      <section>
        <h2>Deleting your data</h2>
        <p>
          Deleting Bookworm removes all of its storage from that device. Copies in your device backups follow
          Apple’s backup settings.
        </p>
      </section>

      <section>
        <h2>Children</h2>
        <p>Bookworm does not collect personal information from anyone, children included.</p>
      </section>

      <section>
        <h2>Questions and changes</h2>
        <p>
          Email <a href={`mailto:${contactEmail}`}>{contactEmail}</a> with privacy questions. If Bookworm’s data
          handling changes, we will update this policy and its effective date before the change ships.
        </p>
      </section>

      <p>Bookworm Writing Tutor · Koinophobia Labs</p>
    </main>
  );
}
