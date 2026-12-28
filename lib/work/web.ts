import { sendLeadEmail } from "../acquisition/intake";
import type { LeadInput } from "../acquisition/leads";
import { hostedPreview } from "../team/db";
import { mailConfigured } from "../team/auth";
import type { Notice } from "./board";

// Off in production until Blake turns it on. Separate from the selling desk's switch.
export const workEnabled = () => process.env.WAY_IN_WORK_ENABLED === "true" || hostedPreview() || process.env.NODE_ENV !== "production";

async function send(to: string, subject: string, text: string) {
  if (!mailConfigured()) throw Error("Email is not configured.");
  const from = process.env.CONTACT_FROM_EMAIL!.trim(), sender = from.match(/<([^<>]+)>$/)?.[1] || from;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: `Way In <${sender}>`, reply_to: sender, to, subject, text }), signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw Error("Email provider rejected the message.");
}
export async function sendCode(email: string, code: string) {
  if (process.env.VERCEL_ENV !== "production") {
    if (process.env.NODE_ENV !== "production") console.info(`way-in: local sign-in code ${code}`); // Local testing only.
    return;
  }
  await send(email, `${code} is your Way In code`, `Your Way In code is ${code}. It works for 10 minutes.\n\nIf you didn't ask for this, ignore it.`);
}
// Job board news. It's already saved, so a failed email never loses anything.
export async function sendNotices(notices: Notice[] = []) {
  if (process.env.VERCEL_ENV !== "production") return;
  await Promise.all(notices.map(n => send(n.email, n.subject.replace(/\s+/g, " "), n.text).catch(() => console.error("way-in: board email failed"))));
}
// The sale is already saved. A failed email never loses it: Blake still sees it on the dashboard.
export async function tellBlake(lead: LeadInput & { id: string }) {
  if (process.env.VERCEL_ENV !== "production") return;
  await sendLeadEmail(lead, lead.id).catch(() => undefined);
}
