// What people can sell in Way In. They only sell to people they know, and they're paid when they close it.
// The app keeps a copy for when it's offline (native/CareerApp/Core/WorkCatalog.swift). Change both.
import { SERVICES } from "../team/config";
import { LESSON_REFUND, personalOffers } from "../acquisition/personal-offers";
import { partnerOffers } from "../acquisition/partner-offers";

export const RATE_BPS = 2000; // 20% of what the client pays, only when the seller closes it. Blake, 2026-12-27.
export const WORK_TERMS = "2026-12-27-sell-draft";
export const DAILY_LINKS = 10;
export const LINK_DAYS = 60;
const price = (id: string) => SERVICES.find(s => s.id === id)!.price!;
const cents = (p: string) => Number(p.replace(/\D/g, "")) * 100;

// App rescue and AI helpers aren't here: Blake prices those himself after looking.
export type JobKind = "app-build" | "website-fix" | "new-website" | "personal";
export type PayOffer = "fix" | "tune-up" | "personal_lesson";
/** exact: the price never changes. pay: the client can pay for it on the link, before Blake is involved. */
export type WorkOffer = { name: string; price: number; exact: boolean; gets: string; when: string; pay?: PayOffer };
export type WorkJob = {
  id: JobKind; title: string; look: string; sells: string; from: number;
  spot: string[]; skip: string; message: string; offers: WorkOffer[]; answers: { q: string; a: string }[];
  hello: string; ask: string; needsSite: boolean; desk: boolean;
};
const builder = "I know a builder in Chicago who's shipped 9 apps of his own.";
const paid = "I get paid if you hire him. Want to see what it costs?";
const who = { q: "Who does the work?", a: "Blake Taylor at Koinophobia Labs in Chicago. I set it up, he builds it." };
export const JOBS: WorkJob[] = [
  { id: "app-build", title: "App builds", look: "Someone who needs an app built", sells: "A fixed-price app build", from: price("site"),
    spot: ["They have a design, a prototype or a written plan", "They want it in the next 3 months", "They know it costs money"],
    skip: "Skip anyone with only an idea, or who wants to pay with a share of the company.",
    message: `${builder} He builds apps for a fixed price, from $2,500. ${paid}`,
    offers: [{ name: "App build", price: price("site"), exact: false, gets: "The app built and sent to the App Store.", when: "Usually 4 to 10 weeks, plus Apple's review." }],
    answers: [
      { q: "How much is it?", a: "It starts at $2,500. Blake reads what you need and gives you the exact price in writing before anything starts." },
      { q: "Do I pay it all at once?", a: "No. It's half to start. The rest is set out in the written price." },
      { q: "Who owns the app?", a: "You do. The code, the accounts and the listing are yours." },
      { q: "Will Apple approve it?", a: "Nobody can promise that. Apple decides." }, who],
    hello: "Get your app built.", ask: "What do you want built, and how far along is it?", needsSite: false, desk: false },
  { id: "website-fix", title: "Website fixes", look: "A business you know with something broken on its site", sells: "One fix, or a full tune-up", from: price("fix"),
    spot: ["You know the owner", "You saw the problem yourself", "The business is still open"],
    skip: "Skip businesses you don't know. No cold messages.",
    message: `I noticed something on your website isn't working. I know a builder in Chicago who fixes sites for a fixed price, from $299. ${paid}`,
    offers: [
      { name: partnerOffers.fix.name, price: partnerOffers.fix.amount, exact: true, gets: "One problem fixed: a dead form, a broken link or a bad phone layout.", when: "48 to 72 hours after Blake confirms what's being fixed.", pay: "fix" },
      { name: partnerOffers["tune-up"].name, price: partnerOffers["tune-up"].amount, exact: true, gets: "Several problems fixed: forms, speed, phone layout, links and search basics.", when: "Blake gives the date after he looks.", pay: "tune-up" }],
    answers: [
      { q: "Which one do I need?", a: "One thing broken is The Fix. A few things broken is the Tune-Up." },
      { q: "How fast is it?", a: "The Fix takes 48 to 72 hours once Blake confirms what's being fixed. For the Tune-Up he gives you the date." },
      { q: "Do I need a new website?", a: "Not for this. He fixes the one you have." }, who],
    hello: "Get your website fixed.", ask: "What isn't working on your site?", needsSite: true, desk: true },
  { id: "new-website", title: "New websites", look: "A business with no website, or a very old one", sells: "A new site that works on phones", from: price("site"),
    spot: ["You know the owner", "They've said they need a website", "They know it costs money"],
    skip: "Skip businesses you don't know. No cold messages.",
    message: `I know a builder in Chicago who makes websites for small businesses. It's a fixed price, from $2,500, and he puts it in writing first. ${paid}`,
    offers: [{ name: "New Site", price: price("site"), exact: false, gets: "A fast new website that works on phones.", when: "Blake gives the date with the written price." }],
    answers: [
      { q: "How much is it?", a: "It starts at $2,500. Blake looks at what you need and gives you the exact price in writing before anything starts." },
      { q: "Can he fix the one I have?", a: "Maybe. One fix is $299 and a tune-up is $750. Tell me what's wrong with it." },
      { q: "How long does it take?", a: "It depends on the site. Blake puts the date in writing with the price." }, who],
    hello: "Get a new website.", ask: "What should the new site do for your business?", needsSite: false, desk: false },
  { id: "personal", title: "Personal projects", look: "Someone who wants a page, a small app, or to learn to build", sells: "Lessons, one-page sites and small apps", from: cents(personalOffers.lesson.price),
    spot: ["They've talked about making something", "It's one clear thing", "They know it costs money"],
    skip: "Skip anyone under 18.",
    message: `${builder} He teaches people to build their own thing with AI, and he makes small sites and apps too. Lessons are $75 an hour. ${paid}`,
    offers: [
      { name: "1:1 lesson", price: cents(personalOffers.lesson.price), exact: true, gets: "One hour on video. They start building their idea with Blake.", when: "They pick a time after paying.", pay: "personal_lesson" },
      { name: personalOffers["personal-site"].short, price: cents(personalOffers["personal-site"].price), exact: true, gets: "One page that works on phones, with one round of changes.", when: "Blake gives the date in writing." },
      { name: "Small app", price: cents(personalOffers["personal-app"].price), exact: false, gets: "One main feature. Opens from a link on any phone.", when: "Blake gives the date with the written price." }],
    answers: [
      { q: "Do I need to know how to code?", a: "No. Bring your idea and your computer." },
      { q: "Can I get my money back on a lesson?", a: LESSON_REFUND.replace("’", "'") },
      { q: "Does Blake make it, or do I?", a: "Either one. In a lesson you make it with him. Or he makes it for you." }, who],
    hello: "Make your own thing.", ask: "What do you want to make or learn?", needsSite: false, desk: false },
];
export const jobOf = (id: unknown) => JOBS.find(j => j.id === id) ?? null;
export const share = (cents: number, bps = RATE_BPS) => Math.round(cents * bps / 10000);
export const introLink = (code: string, origin = "https://koinophobialabs.com") => `${origin}/way-in/hello/${code}`;
export const usd = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents % 100 ? 2 : 0 });

export const STATUSES = ["waiting", "yes", "talking", "quoted", "closed"] as const;
export type IntroStatus = (typeof STATUSES)[number];
export const STATUS_LABEL: Record<IntroStatus | "paid" | "refunded", string> = {
  waiting: "Waiting on them", yes: "They said yes", talking: "Talking", quoted: "Price sent", closed: "Not a fit", paid: "Paid", refunded: "Refunded",
};
// Only customers who really paid, and weren't refunded, become a resume line.
export function introResumeLine(clients: number, cents: number) {
  if (!clients) return null;
  return `Closed ${clients} ${clients === 1 ? "sale" : "sales"} worth ${usd(cents)} in app and website work, as an independent contractor through Way In.`;
}
