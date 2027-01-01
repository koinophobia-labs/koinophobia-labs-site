// The Way In app talks to this. Sign-in is a bearer token, never a cookie, so another site can't act for someone.
import type { NextRequest } from "next/server";
import { trustedClientKey } from "@/lib/acquisition/intake-abuse";
import { must } from "@/lib/earn/must";
import { rateLimit } from "@/lib/team/auth";
import { hostedPreview, teamDatabase, transaction } from "@/lib/team/db";
import { Fault } from "@/lib/team/domain";
import { boardAction, browse, mine, people, thread } from "@/lib/work/board";
import { markLead, myLeads, practice, takeLead } from "@/lib/work/leads";
import { agreeIntro, closeMember, createIntro, endSession, join, jobList, newCode, overview, publicJobs, verify, workMember } from "@/lib/work/store";
import { sendCode, sendNotices, tellBlakeWaiting, workEnabled } from "@/lib/work/web";

export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store" };
const bearer = (r: NextRequest) => r.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9_-]{20,199})$/)?.[1] ?? null;
const linkOrigin = (r: NextRequest) => process.env.NODE_ENV === "production" ? "https://koinophobialabs.com" : r.nextUrl.origin;
const failed = (e: unknown) => {
  if (!(e instanceof Fault)) console.error("way-in: request failed", e instanceof Error ? e.name : "");
  return Response.json({ error: e instanceof Fault ? e.message : "Something went wrong. Try again." }, { status: e instanceof Fault ? e.status : 500, headers });
};
type Context = { params: Promise<{ action: string }> };

export async function GET(request: NextRequest, context: Context) {
  try {
    must(workEnabled(), "Not open yet.", 404);
    const { action } = await context.params;
    if (action === "jobs") return Response.json({ jobs: hostedPreview() ? publicJobs() : await jobList(teamDatabase()) }, { headers });
    must(["me", "board", "board-mine", "board-people", "board-thread", "leads"].includes(action), "Not found.", 404); must(!hostedPreview(), "This preview is read-only.", 409);
    const db = teamDatabase(), at = request.nextUrl.searchParams;
    if (action === "board") {
      await rateLimit(db, "board-read:" + trustedClientKey(request), 300);
      const who = bearer(request) ? await workMember(db, bearer(request)) : null;
      return Response.json(await browse(db, who, { text: at.get("text") ?? "", kind: at.get("kind") ?? "", remote: at.get("remote") ?? "", pay: at.get("pay") ?? "", unit: at.get("unit") ?? "" }), { headers });
    }
    const me = await workMember(db, bearer(request));
    if (action === "leads") return Response.json(await myLeads(db, me), { headers });
    if (action === "board-mine") return Response.json(await mine(db, me), { headers });
    if (action === "board-people") return Response.json(await people(db, me, at.get("job")), { headers });
    if (action === "board-thread") return Response.json(await thread(db, me, at.get("id")), { headers });
    return Response.json(await overview(db, me, linkOrigin(request)), { headers });
  } catch (e) { return failed(e); }
}
export async function POST(request: NextRequest, context: Context) {
  try {
    must(workEnabled(), "Not open yet.", 404); must(!hostedPreview(), "This preview is read-only.", 409);
    const { action } = await context.params, raw = await request.text();
    must(raw.length <= (action === "board-apply" ? 60000 : 12000), "Request too large.", 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw || "{}"); } catch { throw new Fault("Invalid request."); }
    must(body && typeof body === "object" && !Array.isArray(body), "Invalid request.");
    const db = teamDatabase(), ip = trustedClientKey(request), email = String(body.email ?? "").trim().toLowerCase().slice(0, 254);
    if (action === "join" || action === "code") {
      await rateLimit(db, "work-code-ip:" + ip, 10); await rateLimit(db, "work-code:" + email, 3);
      const found = await transaction(q => action === "join" ? join(q, body) : newCode(q, body.email));
      // Same answer for unknown emails and failed sends, so this can't be used to look people up.
      if (found) await sendCode(found.email, found.code).catch(() => console.error("way-in: sign-in email failed"));
      return Response.json({ ok: true }, { headers });
    }
    if (action === "verify") {
      await rateLimit(db, "work-verify-ip:" + ip, 20); await rateLimit(db, "work-verify:" + email, 5);
      return Response.json(await transaction(q => verify(q, body)), { headers });
    }
    const session = bearer(request);
    if (action === "sign-out") { if (session) await endSession(db, session); return Response.json({ ok: true }, { headers }); }
    if (action.startsWith("board-")) {
      const me = await workMember(db, session); await rateLimit(db, "board-write:" + me.id, 200);
      const done = await transaction(q => boardAction(q, me, action.slice(6), body));
      must(done, "Not found.", 404); await Promise.all([sendNotices(done.notices), tellBlakeWaiting(done.waiting)]);
      return Response.json(done.reply, { headers });
    }
    return Response.json(await transaction(async q => {
      const me = await workMember(q, session);
      if (action === "agree") return agreeIntro(q, me, body);
      if (action === "introduce") return createIntro(q, me, body, linkOrigin(request));
      if (action === "practice") return practice(q, me, body);
      if (action === "lead-take") { await takeLead(q, me); return myLeads(q, me); }
      if (action === "lead-mark") { await markLead(q, me, body); return myLeads(q, me); }
      if (action === "delete-account") { must(body.confirm === true, "Confirm first."); return closeMember(q, me); }
      throw new Fault("Not found.", 404);
    }), { headers });
  } catch (e) { return failed(e); }
}
