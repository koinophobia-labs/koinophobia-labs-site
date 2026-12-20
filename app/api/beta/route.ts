import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { storeLead } from "@/lib/acquisition/leads";
import { checkRateLimit, INTAKE_RATE_MAX, INTAKE_RATE_WINDOW_MS, sendInternalEmail } from "@/lib/acquisition/intake";
import { trustedClientKey } from "@/lib/acquisition/intake-abuse";
import { consumeAuditRateLimit } from "@/lib/audits";
import { isTrustedMutationRequest } from "@/lib/security/origin";
import { betaDedupeKey, betaEmailText, betaLeadInput, validateBetaSignup } from "@/lib/martial-god-beta";

const headers = { "cache-control": "no-store", "x-content-type-options": "nosniff" };

function reply(body: Record<string, unknown>, status: number, requestId: string) {
  return NextResponse.json({ requestId, ...body }, { status, headers: { ...headers, "x-request-id": requestId } });
}
function log(event: string, requestId: string, details: Record<string, unknown> = {}) {
  console.info(JSON.stringify({ scope: "potmg-beta", event, requestId, ...details }));
}

async function rateLimited(request: NextRequest) {
  const key = trustedClientKey(request);
  if (process.env.DATABASE_URL) {
    try {
      const actorKey = `potmg-beta:${createHash("sha256").update(key).digest("hex").slice(0, 32)}`;
      const result = await consumeAuditRateLimit({ actorKey, limit: INTAKE_RATE_MAX, windowSeconds: INTAKE_RATE_WINDOW_MS / 1000 });
      return !result.allowed;
    } catch { /* fall back to the in-memory limiter */ }
  }
  return checkRateLimit(`potmg-beta:${key}`);
}

export async function POST(request: NextRequest) {
  const requestId = crypto.randomUUID();
  if (!isTrustedMutationRequest(request)) return reply({ ok: false, message: "The request origin was rejected." }, 403, requestId);
  if (await rateLimited(request)) { log("rate_limited", requestId); return reply({ ok: false, message: "Too many attempts. Please wait 10 minutes and try again." }, 429, requestId); }
  let form: FormData;
  try { form = await request.formData(); } catch { return reply({ ok: false, message: "Please refresh and try again." }, 400, requestId); }
  if (String(form.get("companyWebsite") || "").trim()) { log("honeypot_rejected", requestId); return reply({ ok: false, message: "The submission was rejected." }, 400, requestId); }

  const parsed = validateBetaSignup(form);
  if (!parsed.signup) return reply({ ok: false, message: "Please fix the highlighted fields.", errors: parsed.errors }, 422, requestId);
  const signup = parsed.signup;

  let saved = false;
  let created = false;
  try { const result = await storeLead(betaLeadInput(signup), betaDedupeKey(signup.email)); saved = true; created = result.created; }
  catch { log("storage_failed", requestId); }

  // Email once per new sign-up; still email when storage failed so nobody is lost.
  let emailed = false;
  if (created || !saved) {
    const delivery = await sendInternalEmail({ subject: "New beta sign-up: Path of the Martial God", text: betaEmailText(signup), reply_to: signup.email }, betaDedupeKey(signup.email));
    emailed = delivery.ok;
  }
  if (!saved && !emailed) { log("not_recorded", requestId); return reply({ ok: false, message: "We couldn't save your sign-up. Please try again in a few minutes." }, 503, requestId); }
  log("accepted", requestId, { saved, created, emailed });
  return reply({ ok: true, alreadySignedUp: saved && !created }, 200, requestId);
}
