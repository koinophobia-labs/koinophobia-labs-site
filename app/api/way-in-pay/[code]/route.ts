import type { NextRequest } from "next/server";
import { trustedClientKey } from "@/lib/acquisition/intake-abuse";
import { auditCheckoutAvailable } from "@/lib/acquisition/audit-checkout";
import { createOfferCheckout } from "@/lib/acquisition/service-checkout";
import { must } from "@/lib/earn/must";
import { isTrustedMutationRequest } from "@/lib/security/origin";
import { rateLimit } from "@/lib/team/auth";
import { hostedPreview, teamDatabase } from "@/lib/team/db";
import { Fault } from "@/lib/team/domain";
import { payIntro } from "@/lib/work/store";
import { workEnabled } from "@/lib/work/web";
export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
// The pay button on a customer's link. Prices come from the server, never from the page.
export async function POST(request: NextRequest, context: { params: Promise<{ code: string }> }) {
  try {
    must(workEnabled(), "Not found.", 404); must(isTrustedMutationRequest(request), "Origin rejected.", 403); must(!hostedPreview(), "This preview is read-only.", 409);
    must(auditCheckoutAvailable(), "Checkout is closed right now. Email blake@koinophobialabs.com.", 503);
    const db = teamDatabase(), { code } = await context.params;
    await rateLimit(db, "work-pay:" + trustedClientKey(request), 10);
    const url = await payIntro(db, code, request.nextUrl.searchParams.get("offer"), offer => createOfferCheckout(offer, { source: "way-in-sale", email: "" }, request.nextUrl.origin));
    return new Response(null, { status: 303, headers: { ...headers, Location: url } });
  } catch (e) {
    if (!(e instanceof Fault)) console.error("way-in: checkout failed", e instanceof Error ? e.name : "");
    return new Response(e instanceof Fault ? e.message : "We couldn't open checkout. Try again, or email blake@koinophobialabs.com.", { status: e instanceof Fault ? e.status : 500, headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" } });
  }
}
