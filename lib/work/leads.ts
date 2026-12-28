// Leads for people who don't know anyone to sell to. The lead generator finds a business with something broken on its
// site, Blake adds the file, and the app hands out one at a time. Calls only, by hand. A text or email comes after a yes.
import { randomUUID } from "node:crypto";
import type { Queryable } from "../payments";
import { must } from "../earn/must";
import { PRACTICE, canCallNow, isZone, phoneDigits, practicePassed } from "../earn/rules";
import { Fault, owner, textInput } from "../team/domain";
import { validateImport } from "../team/lead-import";
import { confirmedLeverage } from "../team/leverage";
import { plainFinding, type DisplayFinding } from "../team/plain-findings";
import { contactKeys, isOptedOut } from "../team/store";
import type { Lead, Partner } from "../team/types";
import { JOBS, WORK_TERMS } from "./catalog";
import type { WorkMember } from "./store";

export const HOLD_DAYS = 7, HAND = 5, DAILY_LEADS = 10, MAX_CALLS = 3, FRESH_DAYS = 45;
const OFFERS: Record<string, [job: "website-fix" | "new-website", name: string]> = { fix: ["website-fix", "The Fix"], tune: ["website-fix", "Site Tune-Up"], site: ["new-website", "New Site"] };
/** How a seller sees it for themselves before calling. Anything they couldn't see on their own phone isn't handed out. */
export function howToCheck(f: DisplayFinding): string | null {
  switch (f.check ?? f.name) {
    case "Slow page": return "Open their site on your phone, off Wi-Fi. Count how long it takes.";
    case "Dead contact / booking / order link": return f.label?.trim() ? `Open the page and tap '${f.label.trim()}'. See if it works.` : "Open the page and tap the contact, booking or order link. See if it works.";
    case "Closed Google Form": return "Open their form. See if it says it's closed.";
    case "Booking widget failure": return "Open their booking page. See if it shows an error.";
    case "HTTPS failure": return f.key === "mixed-content" ? "Open the page and look for missing pictures." : "Open their site and look for a security warning. If you see one, don't go past it.";
    case "Mobile layout": return f.key === "horizontal-overflow" ? "Open the page on your phone and swipe left. See if it slides sideways." : "Open the page on your phone. See if it's hard to read or tap.";
    case "Mobile contact route": return "Open their site on your phone. See if there's a way to call or book before you scroll.";
    case "Broken image": return "Open the page on your phone. Look for a picture that doesn't load.";
    case "Wrong key link": return "Tap their social media links. See if one goes back to their own homepage.";
    case "Unfinished content": return "Open the page and look for unfinished text.";
    default: return null;
  }
}
export type WorkLead = {
  id: string; business: string; place: string; phone: string; website: string; problem: string; check: string; see: string;
  job: string; offer: string; price: number; exact: boolean; status: string; calls: number; callNow: boolean; wait: "today" | "hours" | null; localTime: string; opener: string; message: string; intro: string | null;
};
const mineOpen = "status in ('new','no_answer','interested')";
// A lead nobody touched for a week goes back for someone else. One with a link out is held a month.
const lapsed = `((status in ('new','no_answer') and worked_at<now()-interval '${HOLD_DAYS} days') or (status='interested' and worked_at<now()-interval '30 days'))`;

const shape = (r: Record<string, unknown>, m: WorkMember, now = new Date()): WorkLead => {
  const zone = r.time_zone as string, open = isZone(zone) && canCallNow(zone, now), first = m.name.trim().split(/\s+/)[0], problem = String(r.problem);
  const calledToday = r.status === "no_answer" && now.getTime() - new Date(r.worked_at as string).getTime() < 20 * 3600000;
  const exact = r.job === "website-fix", cost = `$${(Number(r.price) / 100).toLocaleString("en-US")}`;
  return {
    id: String(r.id), business: String(r.business), place: `${r.city}, ${r.state}`, phone: String(r.phone), website: String(r.website), problem, check: String(r.check_it), see: String(r.see_url),
    job: String(r.job), offer: String(r.offer), price: Number(r.price), exact, status: String(r.status), calls: Number(r.calls), callNow: open && !calledToday, wait: calledToday ? "today" : open ? null : "hours",
    localTime: new Intl.DateTimeFormat("en-US", { timeZone: zone, hour: "numeric", minute: "2-digit" }).format(now),
    opener: `Hi, this is ${first} with Way In. This is a sales call, so I'll be quick. I looked at your website. ${problem} We fix that. Is that something you'd want fixed?`,
    message: `Hi, it's ${first} from Way In. Here's what we talked about. ${problem} ${exact ? `${r.offer} is a flat ${cost}` : `A new site starts at ${cost}`}. I get paid if you hire us. Tell me to stop and I won't message again.`,
    intro: (r.intro_id as string) ?? null,
  };
};
const ready = async (q: Queryable, m: WorkMember) => {
  must((await q.query("select 1 from earn_members where id=$1 and terms_version=$2", [m.id, WORK_TERMS])).rows[0], "Agree to the selling rules first.", 428);
  must(m.status === "active", "New sales are paused on your account. Contact Blake.", 403);
};
export async function myLeads(q: Queryable, m: WorkMember) {
  const trained = !!(await q.query("select 1 from earn_members where id=$1 and trained_at is not null", [m.id])).rows[0];
  const rows = (await q.query(`select * from earn_leads where member_id=$1 and ${mineOpen} and not ${lapsed} order by (status='interested') desc,worked_at`, [m.id])).rows;
  const more = !!(await q.query(`select 1 from earn_leads where (status='open' or ${lapsed}) and not ($1=any(past_members)) and member_id is distinct from $1 and found_at>now()-interval '${FRESH_DAYS} days' limit 1`, [m.id])).rows[0];
  return { trained, more, leads: rows.map(r => shape(r, m)), practice: trained ? [] : PRACTICE.map(p => ({ q: p.q, a: [...p.a] })) };
}
export async function practice(q: Queryable, m: WorkMember, input: Record<string, unknown>) {
  must(practicePassed(input.answers), "Not quite. Look at the answers again and retry.", 409);
  await q.query("update earn_members set trained_at=coalesce(trained_at,now()) where id=$1", [m.id]);
  return { ok: true };
}
export async function takeLead(q: Queryable, m: WorkMember) {
  await ready(q, m);
  // One at a time per person, so two quick taps can't get around the limits.
  const me = (await q.query("select trained_at from earn_members where id=$1 for update", [m.id])).rows[0];
  must(me.trained_at, "Finish the practice call first.", 403);
  const n = (await q.query(`select count(*) filter(where member_id=$1 and ${mineOpen} and not ${lapsed} and status<>'interested')::int hand,
    (select count(*)::int from earn_lead_takes where member_id=$1 and at>now()-interval '24 hours') today from earn_leads`, [m.id])).rows[0];
  must(n.hand < HAND, `You have ${HAND} going. Finish one first.`, 409);
  must(n.today < DAILY_LEADS, `That's ${DAILY_LEADS} for today. Come back tomorrow.`, 429);
  const rows = (await q.query(`select * from earn_leads where (status='open' or ${lapsed}) and not ($1=any(past_members)) and member_id is distinct from $1
    and found_at>now()-interval '${FRESH_DAYS} days' order by fit desc,id limit 60 for update skip locked`, [m.id])).rows;
  // Someone open right now comes first.
  rows.sort((a, b) => Number(canCallNow(b.time_zone)) - Number(canCallNow(a.time_zone)));
  const desk = new Set(((await q.query("select email,phone,website from team_leads")).rows as Lead[]).flatMap(contactKeys));
  for (const r of rows) {
    const l = { email: "", phone: r.phone, website: r.website };
    // Checked again now: they may have said no, or become Jayvon's, since the file was added.
    if (await isOptedOut(q, l)) { await q.query("update earn_leads set status='do_not_contact',member_id=null where id=$1", [r.id]); continue; }
    if (r.contact_keys.some((k: string) => desk.has(k))) { await q.query("update earn_leads set status='gave_up',member_id=null where id=$1", [r.id]); continue; }
    await q.query("update earn_leads set status='new',member_id=$2,past_members=case when member_id is null then past_members else array_append(past_members,member_id) end,calls=0,intro_id=null,worked_at=now() where id=$1", [r.id, m.id]);
    await q.query("insert into earn_lead_takes(member_id,lead_id) values($1,$2)", [m.id, r.id]);
    return { ok: true };
  }
  throw new Fault("No leads right now. More are on the way.", 404);
}
export async function markLead(q: Queryable, m: WorkMember, input: Record<string, unknown>) {
  const l = (await q.query(`select * from earn_leads where id=$1 and member_id=$2 and ${mineOpen} for update`, [textInput(input.id, "Lead", true, 80), m.id])).rows[0];
  must(l, "This lead isn't yours anymore.", 404);
  const s = input.status;
  must(["no_answer", "interested", "not_interested", "do_not_contact", "fixed"].includes(s as string), "Pick what happened.");
  // Saying no always works, even while paused.
  if (s !== "do_not_contact") must(m.status === "active", "New sales are paused on your account. Contact Blake.", 403);
  const calls = l.calls + (s === "no_answer" ? 1 : 0);
  await q.query("update earn_leads set status=$2,calls=$3,worked_at=now() where id=$1", [l.id, s === "no_answer" && calls >= MAX_CALLS ? "gave_up" : s, calls]);
  if (s === "do_not_contact") {
    const boss = (await q.query("select id from team_partners where role='owner' and active order by created_at limit 1")).rows[0];
    must(boss, "Couldn't save that. Don't contact them, and tell Blake.", 503);
    for (const key of l.contact_keys) await q.query("insert into team_opt_outs(key,recorded_by) values($1,$2) on conflict do nothing", [key, boss.id]);
    if (l.intro_id) await q.query("update earn_intros set status='closed',updated_at=now() where id=$1 and status='waiting'", [l.intro_id]);
  }
  return { ok: true };
}
/** The link for a lead who said yes. It has to be this person's lead, and it always sells what the lead was found for. */
export async function leadForLink(q: Queryable, m: WorkMember, id: unknown, job: unknown) {
  const l = (await q.query("select * from earn_leads where id=$1 and member_id=$2 for update", [textInput(id, "Lead", true, 80), m.id])).rows[0];
  must(l && l.status === "interested", "Mark that they said yes first.", 409);
  must(l.job === job, "Pick something from the list."); must(!l.intro_id, "They already have a link.", 409);
  return l.id as string;
}
/** Leads go back when someone leaves. */
export const releaseLeads = async (q: Queryable, id: string) => {
  await q.query("update earn_leads set member_id=null,status=case when status in ('new','no_answer') then 'open' when status='interested' then 'gave_up' else status end,past_members=array_append(past_members,$1) where member_id=$1", [id]);
  await q.query("delete from earn_lead_takes where member_id=$1", [id]);
};

export type LeadCounts = { open: number; working: number; interested: number; done: number };
export const leadCounts = async (q: Queryable): Promise<LeadCounts> => (await q.query(`select count(*) filter(where (status='open' or (status in ('new','no_answer') and ${lapsed})) and found_at>now()-interval '${FRESH_DAYS} days')::int open,
  count(*) filter(where status in ('new','no_answer') and not ${lapsed})::int working,count(*) filter(where status='interested')::int interested,
  count(*) filter(where status in ('not_interested','do_not_contact','fixed','gave_up'))::int done from earn_leads`)).rows[0] as LeadCounts;
/** The generator's own file. Everything is checked the same way as Jayvon's imports. Only businesses with a phone number fit here. */
export async function importLeadFile(q: Queryable, p: Partner, body: unknown) {
  owner(p);
  const rows = validateImport(body, p), taken = new Set<string>();
  for (const l of (await q.query("select email,phone,website from team_leads")).rows as Lead[]) contactKeys(l).forEach(k => taken.add(k));
  for (const r of (await q.query("select unnest(contact_keys) k from earn_leads union select unnest(contact_keys) from earn_businesses")).rows) taken.add(r.k);
  let added = 0, skipped = 0;
  for (const l of rows) {
    const phone = phoneDigits(l.phone), offer = OFFERS[l.suggested_offer.id], top = confirmedLeverage(l.evidence).find(f => howToCheck(f)), keys = contactKeys(l);
    if (!/^[2-9]\d{9}$/.test(phone) || !offer || !top || !isZone(l.time_zone) || keys.some(k => taken.has(k)) || await isOptedOut(q, l)) { skipped++; continue; }
    await q.query(`insert into earn_leads(id,business,city,state,phone,website,time_zone,problem,check_it,see_url,job,offer,price,fit,contact_keys,found_at)
      values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`, [randomUUID(), l.business, l.city, l.state, phone, l.website, l.time_zone, plainFinding(top), howToCheck(top), top.url, offer[0], offer[1],
      JOBS.find(j => j.id === offer[0])!.offers.find(o => o.name === offer[1])!.price, l.fit_score, keys, top.measured_at]);
    keys.forEach(k => taken.add(k)); added++;
  }
  return { ok: true, added, skipped };
}
