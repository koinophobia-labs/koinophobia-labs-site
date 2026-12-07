import type { Metadata, Viewport } from "next";
import Link from "next/link";
import StudioLink from "@/components/brand/StudioLink";

const contactEmail = "koinophobia999@gmail.com";

export const metadata: Metadata = {
  title: "It's a Date Privacy Policy",
  description:
    "How It's a Date: Date Night Ideas handles location, plans, your shared book with a partner, the encrypted relay, purchases and support email.",
  alternates: { canonical: "/its-a-date/privacy" },
};

export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: "#F6F0E7",
};

// Claim sources: Home Base notes/talking-points/its-a-date.md section 8.2, date-planner relay/README.md,
// relay/protocol/PROTOCOL.md (sections 1, 7.3, 10, 12, 18.5.4, 19.3), shared/SUPPLY-API.md, CONCEPT.md 10b
// and the iOS source at build 21. Keep every sentence true to those; change this page when they change.
export default function ItsADatePrivacyPage() {
  return (
    <div className="iad-legal">
      <main className="legal-page">
    <StudioLink />
        <Link className="legal-back" href="/its-a-date/support">
          ← It’s a Date support
        </Link>
        <p className="iad-legal__eyebrow">It’s a Date: Date Night Ideas</p>
        <h1>Privacy Policy</h1>
        <p className="legal-note">Effective December 5, 2026 · It’s a Date for iPhone, version 1.0</p>
        <p>
          It’s a Date is a date planner from Koinophobia Labs. It has no account and does not ask for your email
          address or phone number. Most of what you do stays on your iPhone. This page lists what leaves it, where it
          goes and how long it is kept.
        </p>

        <section>
          <h2>On your iPhone</h2>
          <p>
            Your jar of ideas, saved plans, memory cards, photos, profiles, private notes and preferences are stored
            on your iPhone and protected by iOS data protection. Photos you add are saved as copies without location
            data. Privacy in the app shows what is stored and lets you export it as a zip file.
          </p>
          <p>
            Koi, the part of the app that learns which kinds of dates you two like, runs only on your iPhone. What it
            learns is never synced to your partner or to us, and Delete everything erases it.
          </p>
          <p>
            Your iPhone’s own backup (iCloud Backup or a computer) may include the app’s data, depending on
            your backup settings. That backup belongs to your Apple Account. It’s a Date does not use iCloud to
            sync or share anything.
          </p>
        </section>

        <section>
          <h2>Location</h2>
          <p>
            Location is used only while the app is open, to find places near you, and it is approximate by default.
            You can type a city or ZIP code instead and never grant location access. For a walking plan the app may
            ask for precise location once, for that plan only. There is no background location and no GPS trail or
            location history, and your location is never shown to your partner.
          </p>
        </section>

        <section>
          <h2>Finding places</h2>
          <p>
            To build a plan the app has to look things up, so some information does leave your phone:
          </p>
          <ul>
            <li>
              <strong>Apple Maps (MapKit).</strong>{" "}Place searches send Apple the search words and a map area, and
              travel times send Apple the points between stops. Apple handles these under its own privacy policy.
            </li>
            <li>
              <strong>Our place service.</strong>{" "}The app asks our service on koinophobialabs.com for nearby venues
              and checks whether a place suits a date. It sends a rough area rounded to 2 decimal places (about 1 km),
              the dates and kinds of places you want, and for a single venue its public name and location. It can
              also send your city’s name. These requests carry no user ID, device ID, cookies or plan contents.
              Our own logs for them record the outcome, not your area or the places.
            </li>
            <li>
              <strong>Foursquare.</strong>{" "}Our service looks up venues with Foursquare. Foursquare receives the
              rounded area or the venue’s name and location from our server, not from your phone.
            </li>
            <li>
              <strong>Wikimedia Commons.</strong>{" "}Some place photos come from Wikimedia Commons and load from its
              servers, which see a normal request from your phone.
            </li>
          </ul>
          <p>
            “No location is shared” applies to your partner, not to these lookups: Apple and our place
            service see the area you are searching.
          </p>
        </section>

        <section>
          <h2>Your partner and the encrypted relay</h2>
          <p>
            If you pair with a partner (by QR code or six words, then four matching emoji), your shared jar, plans,
            memory cards and photos travel between your two phones through a small relay that Koinophobia Labs runs
            on Supabase, in the United States. Each item is end-to-end encrypted on your phone with a key that only
            your two phones have. The relay can’t read what it carries, and it deletes each item once your
            partner’s phone has it, or after 30 days if it is never collected. Photos are resized and have
            their location data removed before they are encrypted.
          </p>
          <p>
            The relay sees a random couple ID, your two devices’ public keys, the encrypted items, their sizes
            and the times they were sent. It never sees names, text, places, photos, preferences or locations. Private
            notes and personal preferences are never uploaded, except a rough budget tier, encrypted so only your
            partner’s phone can read it.
          </p>
          <p>
            Supabase keeps standard request logs, including IP address, time and the request’s path and result,
            for up to 7 days. We never copy them into the relay’s database or join them to anything. A pairing
            invite is kept for 15 minutes or until it is used.
          </p>
          <p>
            While you are paired, Wake this phone to sync gives the relay your iPhone’s push token so it can
            send empty “sync now” wake-ups through Apple. A push token identifies a device to Apple.
            Turning the setting off removes the token, and it is deleted when you leave.
          </p>
          <p>
            Nothing tells your partner when you were online or read something. Leave our book (Settings) or Leave
            quietly (Privacy) ends the pairing: the relay deletes the couple and everything still waiting at once.
            Leave quietly sends no message, but your partner will notice that the book stopped syncing, and a partner
            keeps their own copy of what was already shared.
          </p>
        </section>

        <section>
          <h2>Plan links</h2>
          <p>
            You can send a plan as a link to someone without the app. The plan is packed into the part of the link
            after the # sign, which browsers do not send to our server, so the server never sees the plan. The link
            is not encrypted: anyone who has it can read the plan. It carries no coordinates, no address beyond the
            area and no notes. Hearts sent back work the same way.
          </p>
        </section>

        <section>
          <h2>Other things the app can use</h2>
          <ul>
            <li>
              <strong>Speech.</strong>{" "}Speaking instead of typing uses Apple’s on-device speech recognition only.
              The audio is not saved and not sent.
            </li>
            <li>
              <strong>Camera.</strong>{" "}Used only to scan your partner’s invite code.
            </li>
            <li>
              <strong>Contacts.</strong>{" "}Used to pick a first-date check-in buddy. Their number stays on your phone.
              The check-in message goes through your own Messages app; we never receive it.
            </li>
            <li>
              <strong>Calendar.</strong>{" "}Write-only, to add a plan when you ask. The app never reads your calendar.
            </li>
            <li>
              <strong>Face ID.</strong>{" "}iOS handles the lock; the app only learns whether it succeeded.
            </li>
            <li>
              <strong>Notifications and Live Activities.</strong>{" "}Reminders and the Tonight screen run on your phone.
            </li>
          </ul>
          <p>
            Privacy also has a switch named Share anonymous usage with the studio. In this version nothing is sent,
            whatever it is set to. If that changes, this policy will say so first.
          </p>
        </section>

        <section>
          <h2>Reservations, tickets and rides</h2>
          <p>
            Reserve, Tickets and ride buttons open the venue’s or provider’s own site or app, such as
            OpenTable, Resy, Ticketmaster, SeatGeek, Uber or Lyft. What you do there is covered by their privacy
            policies, not this one. Some ticket links may let us earn a small affiliate fee; your price is the same.
          </p>
        </section>

        <section>
          <h2>Purchases</h2>
          <p>
            It’s a Date Plus is sold through Apple. Apple handles payment; the app receives Apple’s
            confirmation of what you bought, never your payment details. When you are paired, your phone can send
            that signed confirmation to your partner’s phone inside an encrypted item so Plus covers both of you.
            The relay can’t read it.
          </p>
        </section>

        <section>
          <h2>No ads or tracking</h2>
          <p>
            The app has no advertising, no third-party analytics SDK and no tracking across apps or websites. Apple may
            separately share crash and usage diagnostics with developers if you allow it in iOS settings, and
            TestFlight provides testing feedback. We do not claim the app collects no data: the place lookups, relay
            metadata and logs above are described as they are.
          </p>
        </section>

        <section>
          <h2>Deleting your data</h2>
          <p>
            Privacy → Delete everything removes your jar, plans, memory cards, photos, profiles and what Koi learned
            from your iPhone. If you are paired, it first leaves the shared book the same way as Leave quietly, which
            deletes the couple’s data on the relay. It can’t remove copies your partner already has, exports
            you saved, or your device backups. Deleting the app also removes its data from your phone.
          </p>
        </section>

        <section>
          <h2>Who handles data for us</h2>
          <ul>
            <li>Apple: MapKit, StoreKit purchases, push wake-ups and on-device speech.</li>
            <li>Foursquare: venue lookups made by our server.</li>
            <li>Supabase: hosts the encrypted relay.</li>
            <li>Vercel: hosts this website and the place service.</li>
          </ul>
        </section>

        <section>
          <h2>This website and support</h2>
          <p>
            These pages are hosted by Vercel, which processes technical request information such as IP address and
            browser details to deliver them. The website uses Vercel Web Analytics; the app does not. Shared plan and
            reply pages are left out of the analytics. See the <Link href="/privacy">website privacy policy</Link>.
          </p>
          <p>
            If you email support, we receive your email address and whatever you include so we can reply; Gmail
            processes those messages. You can ask us to delete that correspondence.
          </p>
        </section>

        <section>
          <h2>Not an emergency service</h2>
          <p>
            The first-date check-in only knows what you send through your own Messages, and It’s a Date is not an
            emergency service. If you are in danger, contact local emergency services.
          </p>
        </section>

        <section>
          <h2>Questions and changes</h2>
          <p>
            Email <a href={`mailto:${contactEmail}`}>{contactEmail}</a>{" "}with privacy questions or requests. If the
            app’s practices change, we will update this policy; the effective date identifies this version.
          </p>
          <p>It’s a Date · Koinophobia Labs</p>
        </section>
      </main>
    </div>
  );
}
