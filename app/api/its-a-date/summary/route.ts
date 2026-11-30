import { RateLimiter, SupplyCache } from "@/lib/its-a-date-supply/cache";
import { handleSummaryRequest, type BulletOutcome } from "@/lib/its-a-date-supply/summary";
import { anthropicBulletModel } from "@/lib/its-a-date-supply/summary-model";
import type { VerifyOutcome } from "@/lib/its-a-date-supply/verify";

// It's a Date place summary (date-planner shared/PLACE-SUMMARY.md). Five date bullets from facts we
// may use, written by claude-haiku-5-5 and checked, plus Google's AI review summary as Google gives it.
// Keys: ANTHROPIC_API_KEY, GOOGLE_PLACES_API_KEY, FOURSQUARE_API_KEY (each optional; missing = no_key).
const limiter = new RateLimiter();
const bullets = new SupplyCache<BulletOutcome>();
const places = new SupplyCache<VerifyOutcome>();
const placeIds = new SupplyCache<string | null>();

export async function GET(request: Request): Promise<Response> {
  return handleSummaryRequest(request, {
    fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
    env: process.env,
    limiter,
    bullets,
    places,
    placeIds,
    model: anthropicBulletModel,
    log: (line) => console.info(line),
  });
}
