import type { Env } from "./types";

/**
 * Affiliate tagging hooks. Every hook reads an optional env var and returns the URL
 * untouched when that var is unset or the URL is not the provider's. We only ever add a
 * publisher/campaign id: never a user id, device id or anything per-request (no subId).
 *
 * Formats to confirm in each program's dashboard before setting the var:
 * - TM_IMPACT_ID: Ticketmaster's Impact deep link (ticketmaster.evyy.net/c/<id>/264167/4272?u=<url>).
 * - SEATGEEK_AID: SeatGeek partner `aid` query parameter.
 * - VIATOR_PID: Viator `pid` + `mcid=42383` + `medium=link` query parameters.
 * - FEVER_AFF: a Fever tracking-link prefix; the encoded destination is appended to it.
 * - FANDANGO_CJ: a CJ publisher id, as a CJ deep link (www.anrdoezrs.net/links/<id>/type/dlg/<url>).
 * No v1 source emits Viator, Fever or Fandango URLs yet; those hooks are ready for curated cards.
 */

const TM_IMPACT_CAMPAIGN = "264167/4272";

function parse(url: string): URL | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed : null;
  } catch {
    return null;
  }
}

function hostIs(url: URL, ...domains: string[]): boolean {
  const host = url.hostname.toLowerCase();
  return domains.some((domain) => host === domain || host.endsWith(`.${domain}`));
}

function cleanId(value: string | undefined): string | null {
  const id = value?.trim();
  return id && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null;
}

function cleanPrefix(value: string | undefined): string | null {
  const prefix = value?.trim();
  return prefix && parse(prefix)?.protocol === "https:" ? prefix : null;
}

export function tagUrl(url: string, env: Env): string {
  const parsed = parse(url);
  if (!parsed) return url;

  if (hostIs(parsed, "ticketmaster.com", "livenation.com", "ticketmaster.ca")) {
    const id = cleanId(env.TM_IMPACT_ID);
    return id ? `https://ticketmaster.evyy.net/c/${id}/${TM_IMPACT_CAMPAIGN}?u=${encodeURIComponent(url)}` : url;
  }
  if (hostIs(parsed, "seatgeek.com")) {
    const id = cleanId(env.SEATGEEK_AID);
    if (!id) return url;
    parsed.searchParams.set("aid", id);
    return parsed.toString();
  }
  if (hostIs(parsed, "viator.com")) {
    const id = cleanId(env.VIATOR_PID);
    if (!id) return url;
    parsed.searchParams.set("pid", id);
    parsed.searchParams.set("mcid", "42383");
    parsed.searchParams.set("medium", "link");
    return parsed.toString();
  }
  if (hostIs(parsed, "feverup.com")) {
    const prefix = cleanPrefix(env.FEVER_AFF);
    return prefix ? `${prefix}${encodeURIComponent(url)}` : url;
  }
  if (hostIs(parsed, "fandango.com")) {
    const id = cleanId(env.FANDANGO_CJ);
    return id ? `https://www.anrdoezrs.net/links/${id}/type/dlg/${url}` : url;
  }
  return url;
}
