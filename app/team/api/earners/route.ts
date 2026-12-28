import type { NextRequest } from "next/server";
import { ownerAction } from "@/lib/earn/store";
import { isTrustedMutationRequest } from "@/lib/security/origin";
import { rateLimit } from "@/lib/team/auth";
import { hostedPreview, teamDatabase, transaction } from "@/lib/team/db";
import { Fault, owner } from "@/lib/team/domain";
import { must } from "@/lib/earn/must";
import { currentPartner } from "@/lib/team/session";
export async function POST(r: NextRequest) {
  try {
    must(isTrustedMutationRequest(r), "Origin rejected.", 403);
    must(!hostedPreview(), "Preview is read-only.", 409);
    const p = await currentPartner();
    must(p, "Sign in.", 401); owner(p);
    await rateLimit(teamDatabase(), "earners:" + p.id, 60);
    const raw = await r.text(); must(raw.length <= 4000, "Request too large.", 413);
    return Response.json(await transaction(q => ownerAction(q, p, JSON.parse(raw))), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: e instanceof Fault ? e.message : "Unable to save that." }, { status: e instanceof Fault ? e.status : 500 });
  }
}
