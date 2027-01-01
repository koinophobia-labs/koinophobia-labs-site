// Money, calling hours and wording for the public Way In sellers. Pure, so the browser can use it too.
// Split approved by Blake 2026-12-26. Since 2027-01-01 the 30% is private: only people he gave a company email get it.
// Everyone else gets 20%, and no public page shows the 30%. Jayvon's own closes (40%) and Messiah's app sales are separate systems.
export const TERMS_VERSION = "2027-01-01";
export const SHARE = { team: 0.3, member: 0.2, coach: 0.1, referrer: 0.1 } as const;
export const isTeamEmail = (email: string) => email.trim().toLowerCase().endsWith("@koinophobialabs.com");
export const DAILY_ADDS = 10;
export const OFFERS = {
  fix: { name: "The Fix", cents: 29900, line: "One broken thing on a business website, fixed." },
  "tune-up": { name: "Site Tune-Up", cents: 75000, line: "The main problems on one website, fixed together." },
} as const;
export type EarnOffer = keyof typeof OFFERS;
export const isEarnOffer = (v: unknown): v is EarnOffer => typeof v === "string" && Object.hasOwn(OFFERS, v);
export const usd = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });

export function split(cents: number, referred: boolean, email: string) {
  const member = Math.round(cents * (isTeamEmail(email) ? SHARE.team : SHARE.member)), coach = Math.round(cents * SHARE.coach);
  const referrer = referred ? Math.round(cents * SHARE.referrer) : 0;
  return { member, coach, referrer, studio: cents - member - coach - referrer };
}

export const ZONES = {
  "America/New_York": "Eastern", "America/Chicago": "Central", "America/Denver": "Mountain", "America/Phoenix": "Arizona",
  "America/Los_Angeles": "Pacific", "America/Anchorage": "Alaska", "Pacific/Honolulu": "Hawaii",
} as const;
export type Zone = keyof typeof ZONES;
export const isZone = (v: unknown): v is Zone => typeof v === "string" && Object.hasOwn(ZONES, v);
// 8 AM to 9 PM where the business is, not where the seller is.
export function canCallNow(zone: Zone, now = new Date()) {
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", hourCycle: "h23" }).format(now));
  return hour >= 8 && hour < 21;
}

export type Status = "new" | "no_answer" | "interested" | "not_interested" | "do_not_contact" | "sold";
export const STATUS: Record<Status, string> = {
  new: "Not called yet", no_answer: "No answer", interested: "Interested", not_interested: "Not interested", do_not_contact: "Do not contact", sold: "Sold",
};
export type Business = {
  id: string; name: string; website: string; phone: string; email: string; zone: Zone; problem: string;
  mayText: boolean; mayEmail: boolean; status: Status;
};
export type Sale = { date: string; offer: EarnOffer; business: string; cents: number; refunded: boolean };
export type DeskData = {
  name: string; code: string; trained: boolean; paused: boolean; earned: number; paid: number; owed: number; owedBack: number;
  pct: number; sales: Sale[]; businesses: Business[]; mailingAddress: string; demo: boolean;
};

const SITE = "https://koinophobialabs.com";
export const payLink = (code: string, offer: EarnOffer, business?: string) =>
  `${SITE}/pay/${offer}?${new URLSearchParams({ partner: code, ...(business ? { lead: business } : {}) })}`;
export const phoneDigits = (v: string) => { const d = v.replace(/\D/g, ""); return d.length === 11 && d[0] === "1" ? d.slice(1) : d; };

const problemText = (p: string) => p.trim().replace(/[.!?]+$/, "");
export const textMessage = (seller: string, code: string, b: Pick<Business, "id" | "problem">) =>
  `Hi, it's ${seller}, from Way In. Here's what we talked about: ${problemText(b.problem)}. Fixing it is a flat ${usd(OFFERS.fix.cents).replace(".00", "")}, and the scope is confirmed with you first: ${payLink(code, "fix", b.id)}\nReply STOP and I won't text again.`;
export const emailMessage = (seller: string, code: string, b: Pick<Business, "id" | "problem" | "name">, address: string) => ({
  subject: `The website problem we talked about at ${b.name}`,
  body: `Hi,\n\nThanks for talking with me. Here's what I saw on your site: ${problemText(b.problem)}.\n\nFixing it is a flat ${usd(OFFERS.fix.cents).replace(".00", "")}. The scope is confirmed with you before any work starts.\n${payLink(code, "fix", b.id)}\n\n${seller}\nIndependent seller, Way In\nWay In is run by Koinophobia Labs, ${address}\n\nReply "stop" and I won't email you again.`,
});

// Practice comes first. Answers are graded on the server.
export const PRACTICE = [
  { q: "The owner picks up. What do you say first?", a: ["Who you are, that it's a sales call, and the one thing you saw", "That their site is losing them thousands of dollars", "That you're calling from Google"], right: 0 },
  { q: "They say, \"Don't call me again.\"", a: ["Ask for one more minute", "Try again next week", "Say okay, hang up and mark Do not contact"], right: 2 },
  { q: "They ask you to text the details.", a: ["Text everyone on your list", "Mark that they said yes, then send that one text", "Ask for their card number instead"], right: 1 },
  { q: "They want to pay over the phone.", a: ["Write the card number down", "Send the payment link so they pay on the secure page", "Take cash and pay it in later"], right: 1 },
  { q: "They ask if it's guaranteed to bring customers.", a: ["Say no. It fixes the problem you showed them", "Say yes", "Change the subject"], right: 0 },
  { q: "They ask who does the work.", a: ["Say you do it all yourself", "Say you can't tell them", "Tell them: Koinophobia Labs, the company that runs Way In"], right: 2 },
] as const;
export const practicePassed = (answers: unknown) =>
  Array.isArray(answers) && answers.length === PRACTICE.length && PRACTICE.every((p, i) => answers[i] === p.right);

// Only real, un-refunded sales become a resume line.
export function resumeLine(sales: Sale[]) {
  const real = sales.filter(s => !s.refunded);
  if (!real.length) return null;
  const total = real.reduce((n, s) => n + s.cents, 0);
  return `Sold ${real.length} website repair ${real.length === 1 ? "project" : "projects"} worth ${usd(total)} to small businesses as an independent seller through Way In.`;
}
