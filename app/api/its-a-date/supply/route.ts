import { RateLimiter, SupplyCache } from "@/lib/its-a-date-supply/cache";
import { handleSupplyRequest } from "@/lib/its-a-date-supply/supply";
import type { SupplyResponse } from "@/lib/its-a-date-supply/types";

// It's a Date supply proxy (contract: date-planner shared/SUPPLY-API.md v1).
// No analytics, no cookies, no user or device ids. Keys stay on the server.
const cache = new SupplyCache<SupplyResponse>();
const limiter = new RateLimiter();

export async function GET(request: Request): Promise<Response> {
  return handleSupplyRequest(request, {
    fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }),
    env: process.env,
    now: Date.now,
    cache,
    limiter,
    log: (line) => console.info(line),
  });
}
