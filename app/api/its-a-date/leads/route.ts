import { RateLimiter, SupplyCache } from "@/lib/its-a-date-supply/cache";
import { HoursCache, PremiumMeter } from "@/lib/its-a-date-supply/hours";
import { handleLeadsRequest, type LeadsResponse } from "@/lib/its-a-date-supply/leads";

// It's a Date trusted leads (date-planner playtest/FIXES-BUILD-12.md S3, shared/SUPPLY-API.md "Leads").
// Up to 15 Foursquare places near a rounded point (2 decimals) that already pass the sit-down or
// bar rules: the apps' candidate pool for food and drinks leads. Nothing about the user is sent.
// Evening and late with a start from 9:30 pm also carry opening hours (FIXES-BUILD-16 A1): a Premium
// field, never cached (WO-0366: Foursquare lets a self-service account cache only ids), with every
// Premium call counted in memory and logged. `hoursCache` stays dormant while HOURS_TTL_MS is 0.
const limiter = new RateLimiter();
const cache = new SupplyCache<LeadsResponse>();
const hoursCache = new HoursCache();
const meter = new PremiumMeter();

export async function GET(request: Request): Promise<Response> {
  return handleLeadsRequest(request, {
    fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
    env: process.env,
    now: Date.now,
    cache,
    limiter,
    log: (line) => console.info(line),
    hoursCache,
    meter,
  });
}
