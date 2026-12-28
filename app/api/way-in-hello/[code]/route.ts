import type { NextRequest } from "next/server";
import { after } from "next/server";
import { trustedClientKey } from "@/lib/acquisition/intake-abuse";
import { must } from "@/lib/earn/must";
import { isTrustedMutationRequest } from "@/lib/security/origin";
import { rateLimit } from "@/lib/team/auth";
import { hostedPreview, teamDatabase, transaction } from "@/lib/team/db";
import { Fault } from "@/lib/team/domain";
import { answerIntro } from "@/lib/work/store";
import { tellBlake, workEnabled } from "@/lib/work/web";
const headers = { "Cache-Control": "no-store" };
export async function POST(request: NextRequest, context: { params: Promise<{ code: string }> }) {
  try {
    must(workEnabled(), "Not found.", 404); must(isTrustedMutationRequest(request), "Origin rejected.", 403); must(!hostedPreview(), "This preview is read-only.", 409);
    const raw = await request.text(); must(raw.length <= 8000, "Request too large.", 413);
    await rateLimit(teamDatabase(), "work-hello:" + trustedClientKey(request), 10);
    let body: Record<string, unknown>; try { body = JSON.parse(raw); } catch { throw new Fault("Invalid request."); }
    must(body && typeof body === "object" && !Array.isArray(body), "Invalid request.");
    const { code } = await context.params, { lead } = await transaction(q => answerIntro(q, code, body));
    if (lead) after(() => tellBlake(lead));
    return Response.json({ ok: true }, { headers });
  } catch (e) {
    if (!(e instanceof Fault)) console.error("way-in: introduction failed", e instanceof Error ? e.name : "");
    return Response.json({ error: e instanceof Fault ? e.message : "Something went wrong. Try again." }, { status: e instanceof Fault ? e.status : 500, headers });
  }
}
