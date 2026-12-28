import { cookies } from "next/headers";
import { hostedPreview, teamDatabase } from "../team/db";
import { mailConfigured } from "../team/auth";
import { sessionMember } from "./store";
import { demoDesk } from "./demo";

export const cookieName = "earn-session";
export const cookieOptions = { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax" as const, path: "/way-in/earn", maxAge: 7 * 86400 };
// Off in production until Blake turns it on.
export const earnEnabled = () => process.env.WAY_IN_EARN_ENABLED === "true" || hostedPreview() || process.env.NODE_ENV !== "production";
// Made-up data only, and never in production.
export const demoAllowed = () => hostedPreview() || process.env.NODE_ENV !== "production";
export { demoDesk };
export async function currentMember() {
  if (hostedPreview()) return null;
  const value = (await cookies()).get(cookieName)?.value;
  return value ? sessionMember(teamDatabase(), value) : null;
}
export async function sendSignIn(email: string, value: string, origin: string) {
  if (process.env.VERCEL_ENV !== "production" || !mailConfigured()) throw Error("Email is disabled outside production.");
  const from = process.env.CONTACT_FROM_EMAIL!.trim(), sender = from.match(/<([^<>]+)>$/)?.[1] || from;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST", headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: `Way In <${sender}>`, reply_to: sender, to: email, subject: "Your Way In sign-in link",
      text: `Tap to sign in to your Way In selling desk. The link works for 15 minutes.\n\n${origin}/way-in/earn/sign-in#${value}\n\nIf you didn't ask for this, ignore it.` }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw Error("Email provider rejected the sign-in email.");
}
