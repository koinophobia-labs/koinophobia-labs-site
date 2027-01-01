import { NextResponse, type NextRequest } from "next/server";
import { trustedClientKey } from "@/lib/acquisition/intake-abuse";
import { addBusiness, apply, finishPractice, requestLink, sessionMember, signIn, signOut, updateBusiness } from "@/lib/earn/store";
import { isTeamEmail } from "@/lib/earn/rules";
import { cookieName, cookieOptions, earnEnabled, sendSignIn } from "@/lib/earn/web";
import { isTrustedMutationRequest } from "@/lib/security/origin";
import { rateLimit } from "@/lib/team/auth";
import { hostedPreview, teamDatabase, transaction } from "@/lib/team/db";
import { Fault } from "@/lib/team/domain";
import { must } from "@/lib/earn/must";

const headers = { "Cache-Control": "no-store" };
export async function POST(request: NextRequest, context: { params: Promise<{ action: string }> }) {
  try {
    must(earnEnabled(), "Not found.", 404);
    must(isTrustedMutationRequest(request), "Origin rejected.", 403);
    must(!hostedPreview(), "This preview is read-only.", 409);
    const { action } = await context.params, raw = await request.text();
    must(raw.length <= 8000, "Request too large.", 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw); } catch { throw new Fault("Invalid request."); }
    must(body && typeof body === "object" && !Array.isArray(body), "Invalid request.");
    const db = teamDatabase(), ip = trustedClientKey(request);
    if (action === "apply") {
      if (body.company) return Response.json({ ok: true }, { headers }); // Hidden field: only bots fill it in.
      await rateLimit(db, "earn-apply:" + ip, 5);
      must(isTeamEmail(String(body.email)), "This page is for the team. Everyone else can sell in the Way In app.", 403);
      return Response.json(await apply(db, body), { headers });
    }
    if (action === "link") {
      await rateLimit(db, "earn-link:" + ip, 8);
      await rateLimit(db, "earn-link:" + String(body.email).trim().toLowerCase().slice(0, 254), 3);
      const found = await requestLink(db, body.email);
      // A failed send answers the same as an unknown email, so it can't reveal who is a member.
      if (found) await sendSignIn(found.email, found.value, request.nextUrl.origin).catch(() => console.error("earn: sign-in email failed"));
      return Response.json({ ok: true }, { headers });
    }
    if (action === "sign-in") {
      await rateLimit(db, "earn-signin:" + ip, 15);
      const response = NextResponse.json({ ok: true }, { headers });
      response.cookies.set(cookieName, await transaction(q => signIn(q, body.token)), cookieOptions);
      return response;
    }
    const session = request.cookies.get(cookieName)?.value;
    if (action === "sign-out") {
      if (session) await signOut(db, session);
      const response = NextResponse.json({ ok: true }, { headers });
      response.cookies.set(cookieName, "", { ...cookieOptions, maxAge: 0 });
      return response;
    }
    const result = await transaction(async q => {
      const me = await sessionMember(q, session);
      must(me, "Please sign in.", 401);
      if (action === "practice") return finishPractice(q, me, body.answers);
      if (action === "add") return addBusiness(q, me, body);
      if (action === "update") return updateBusiness(q, me, body);
      throw new Fault("Not found.", 404);
    });
    return Response.json(result, { headers });
  } catch (e) {
    if (!(e instanceof Fault)) console.error("earn: request failed", e instanceof Error ? e.name : "");
    return Response.json({ error: e instanceof Fault ? e.message : "Something went wrong. Try again." }, { status: e instanceof Fault ? e.status : 500, headers });
  }
}
