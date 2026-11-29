import { RateLimiter, SupplyCache } from "@/lib/its-a-date-supply/cache";
import { handleVerifyRequest, type VerifyOutcome } from "@/lib/its-a-date-supply/verify";

// It's a Date place verify (date-planner playtest/FIXES-BUILD-11.md A3, shared/SUPPLY-API.md "Verify").
// Can a candidate lead stop lead a plan? Foursquare Places (Pro fields only) plus the shared
// date-worthy rules. The point is the venue's own public location; nothing about the user.
const limiter = new RateLimiter();
const cache = new SupplyCache<VerifyOutcome>();

export async function GET(request: Request): Promise<Response> {
  return handleVerifyRequest(request, {
    fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
    env: process.env,
    cache,
    limiter,
    log: (line) => console.info(line),
  });
}
