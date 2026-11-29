import { RateLimiter, SupplyCache } from "@/lib/its-a-date-supply/cache";
import { handleLeadsRequest, type LeadsResponse } from "@/lib/its-a-date-supply/leads";

// It's a Date trusted leads (date-planner playtest/FIXES-BUILD-12.md S3, shared/SUPPLY-API.md "Leads").
// Up to 15 Foursquare places near a rounded point (2 decimals) that already pass the sit-down or
// bar rules: the apps' candidate pool for food and drinks leads. Nothing about the user is sent.
const limiter = new RateLimiter();
const cache = new SupplyCache<LeadsResponse>();

export async function GET(request: Request): Promise<Response> {
  return handleLeadsRequest(request, {
    fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
    env: process.env,
    now: Date.now,
    cache,
    limiter,
    log: (line) => console.info(line),
  });
}
