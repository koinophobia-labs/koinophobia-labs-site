import { randomBytes, randomInt, randomUUID } from "node:crypto";
import type { Queryable } from "../payments";
import { digest, emailInput } from "../team/auth";
import { Fault, owner, textInput } from "../team/domain";
import { must } from "./must";
import { isWayInSale } from "./brand";
import { contactKeys, isOptedOut } from "../team/store";
import type { Lead, Partner } from "../team/types";
import { DAILY_ADDS, OFFERS, SHARE, TERMS_VERSION, isEarnOffer, isTeamEmail, isZone, phoneDigits, practicePassed, split, type Business, type DeskData, type EarnOffer, type Status } from "./rules";

export type Member = { id: string; code: string; name: string; email: string; status: string; trained: boolean; approved?: boolean };
const token = () => randomBytes(32).toString("base64url");
const letters = "abcdefghjkmnpqrstuvwxyz23456789";
const newCode = () => "wi-" + Array.from({ length: 8 }, () => letters[randomInt(letters.length)]).join("");
const member = (r: Record<string, unknown>): Member => ({
  id: String(r.id), code: String(r.code), name: String(r.name), email: String(r.email), status: String(r.status), trained: r.trained_at != null, approved: r.approved_at != null,
});

export async function apply(q: Queryable, input: Record<string, unknown>) {
  must(input.adult === true && input.terms === true, "Confirm you're 18 or older and agree to the rules.");
  const row = [textInput(input.name, "Name", true, 120), emailInput(input.email), textInput(input.city, "City and state", true, 120), textInput(input.why, "Why you want to sell", true, 600)];
  // Same answer whether or not the email is known, so the form can't be used to look people up.
  await q.query(`insert into earn_members(id,code,name,email,city,why,referred_by,terms_version) values($1,$2,$3,$4,$5,$6,$7,$8) on conflict(email) do nothing`,
    [randomUUID(), newCode(), ...row, input.from === "messiah" ? "messiah" : null, TERMS_VERSION]);
  return { ok: true };
}

async function issueLink(q: Queryable, memberId: string, life: string) {
  const value = token();
  await q.query("insert into earn_login_tokens(token_hash,member_id,expires_at) values($1,$2,now()+$3::interval)", [digest(value), memberId, life]);
  return value;
}
export async function requestLink(q: Queryable, rawEmail: unknown) {
  const email = emailInput(rawEmail);
  const row = (await q.query("select id from earn_members where email=$1 and status in ('active','paused')", [email])).rows[0];
  return row ? { email, value: await issueLink(q, row.id, "15 minutes") } : null;
}
export async function signIn(q: Queryable, value: unknown) {
  must(typeof value === "string" && value.length < 200, "This sign-in link is invalid or expired.", 401);
  const row = (await q.query(`delete from earn_login_tokens t using earn_members m where t.token_hash=$1 and t.expires_at>now() and m.id=t.member_id
    and m.status in ('active','paused') returning t.member_id`, [digest(value)])).rows[0];
  must(row, "This sign-in link is invalid or expired.", 401);
  const session = token();
  await q.query("insert into earn_sessions(token_hash,member_id,expires_at) values($1,$2,now()+interval '7 days')", [digest(session), row.member_id]);
  return session;
}
export const signOut = (q: Queryable, session: string) => q.query("delete from earn_sessions where token_hash=$1", [digest(session)]);
export async function sessionMember(q: Queryable, session: string | undefined): Promise<Member | null> {
  if (!session) return null;
  const row = (await q.query(`select m.* from earn_sessions s join earn_members m on m.id=s.member_id
    where s.token_hash=$1 and s.expires_at>now() and m.status in ('active','paused')`, [digest(session)])).rows[0];
  return row ? member(row) : null;
}

export async function finishPractice(q: Queryable, m: Member, answers: unknown) {
  if (!practicePassed(answers)) throw new Fault("Not quite. Look at the answers again and retry.", 409);
  await q.query("update earn_members set trained_at=coalesce(trained_at,now()) where id=$1", [m.id]);
  return { ok: true };
}
const selling = (m: Member) => {
  must(m.status === "active", "Selling is paused on your account. Contact Blake.", 403);
  must(m.approved !== false, "This desk is by approval only.", 403);
  must(m.trained, "Finish the practice call first.", 403);
};

// A shared page host is not one business: a claim or opt-out on it would block everyone else there.
const SHARED = /(^|\.)(facebook|instagram|tiktok|yelp|google|linkedin|twitter|x|youtube|linktr|etsy|doordash|ubereats|grubhub|nextdoor)\.(com|ee|gle)$/;
export function websiteInput(value: unknown) {
  const raw = textInput(value, "Website", true, 500);
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(raw) ? raw : "https://" + raw); } catch { throw new Fault("Enter the business's website address."); }
  must(/^https?:$/.test(url.protocol) && !url.username && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(url.hostname), "Enter the business's website address.");
  must(!SHARED.test(url.hostname.toLowerCase()), "Use the business's own website, not a social or listing page.");
  return url.origin + (url.pathname === "/" ? "" : url.pathname);
}
export async function addBusiness(q: Queryable, m: Member, input: Record<string, unknown>) {
  selling(m);
  const phoneRaw = textInput(input.phone, "Phone", false, 40), phone = phoneDigits(phoneRaw);
  must(!phoneRaw || /^[2-9]\d{9}$/.test(phone), "Enter a 10-digit US phone number.");
  const email = input.email ? emailInput(input.email) : "";
  must(phone || email, "Add a phone number or an email.");
  must(isZone(input.zone), "Pick the business's time zone.");
  const b = { name: textInput(input.name, "Business name", true, 160), website: websiteInput(input.website), phone, email, problem: textInput(input.problem, "What's broken", true, 240) };
  const today = (await q.query("select count(*)::int n from earn_businesses where member_id=$1 and created_at>now()-interval '24 hours'", [m.id])).rows[0].n;
  must(today < DAILY_ADDS, `That's ${DAILY_ADDS} for today. Work the ones you have.`, 429);
  must(!(await isOptedOut(q, b)), "This business asked not to be contacted.", 409);
  const keys = contactKeys(b);
  const mine = (await q.query("select member_id from earn_businesses where contact_keys && $1::text[] and (member_id=$2 or status='sold' or updated_at>now()-interval '30 days') limit 1", [keys, m.id])).rows[0];
  must(!mine, mine?.member_id === m.id ? "You already added this business." : "Someone is already talking to this business.", 409);
  // The private sales desk always comes first.
  const desk = (await q.query("select email,phone,website from team_leads")).rows as Lead[];
  must(!desk.some(l => contactKeys(l).some(k => keys.includes(k))), "Someone is already talking to this business.", 409);
  const id = randomUUID();
  await q.query("insert into earn_businesses(id,member_id,name,website,phone,email,time_zone,problem,contact_keys) values($1,$2,$3,$4,$5,$6,$7,$8,$9)",
    [id, m.id, b.name, b.website, b.phone, b.email, input.zone, b.problem, keys]);
  return { id };
}
export async function updateBusiness(q: Queryable, m: Member, input: Record<string, unknown>) {
  const b = (await q.query("select * from earn_businesses where id=$1 and member_id=$2 for update", [textInput(input.id, "Business", true, 80), m.id])).rows[0];
  must(b, "Business not found.", 404);
  must(!["do_not_contact", "sold"].includes(b.status), "This one is closed.", 409);
  const status = input.status;
  // "sold" is never self-reported: only a confirmed payment sets it.
  must(["no_answer", "interested", "not_interested", "do_not_contact"].includes(status as string), "Pick what happened.");
  // Saying no to calls always works, even while paused. Everything else needs an active seller.
  if (status !== "do_not_contact") selling(m);
  const open = status === "interested";
  await q.query("update earn_businesses set status=$2,may_text=$3,may_email=$4,updated_at=now() where id=$1", [b.id, status, open && input.mayText === true && !!b.phone, open && input.mayEmail === true && !!b.email]);
  if (status === "do_not_contact") {
    const boss = (await q.query("select id from team_partners where role='owner' and active order by created_at limit 1")).rows[0];
    must(boss, "Couldn't save that. Don't contact them, and tell Blake.", 503);
    for (const key of b.contact_keys) await q.query("insert into team_opt_outs(key,recorded_by) values($1,$2) on conflict do nothing", [key, boss.id]);
  }
  return { ok: true };
}

// Runs inside the verified payment transaction. It never blocks a client's payment: no match simply means no credit.
export async function creditEarnSale(q: Queryable, paymentId: string, metadata: Record<string, string> | null | undefined, buyerEmail: string) {
  if (!metadata || !isWayInSale(metadata) || !isEarnOffer(metadata.offer)) return;
  if (!(await q.query("select to_regclass('public.earn_sales') as present")).rows[0]?.present) return;
  // The client's payment must stand even if crediting the seller fails, so failures roll back only this part.
  await q.query("savepoint earn_credit");
  try {
    await credit(q, paymentId, metadata, metadata.offer, buyerEmail);
    await q.query("release savepoint earn_credit");
  } catch {
    await q.query("rollback to savepoint earn_credit");
    console.error("earn: a paid sale was not credited", paymentId);
  }
}
async function credit(q: Queryable, paymentId: string, metadata: Record<string, string>, offer: EarnOffer, buyerEmail: string) {
  const m = (await q.query("select id,email,referred_by from earn_members where code=$1 and status in ('active','paused')", [metadata.partner])).rows[0];
  if (!m || buyerEmail.trim().toLowerCase() === m.email) return; // Nobody earns on their own purchase.
  const pay = (await q.query("select amount,currency,status from crm_payments where id=$1", [paymentId])).rows[0];
  if (!pay || pay.status !== "paid" || pay.currency !== "usd" || pay.amount !== OFFERS[offer].cents) return;
  const b = metadata.lead ? (await q.query("select id,name,website,problem from earn_businesses where id=$1 and member_id=$2", [metadata.lead, m.id])).rows[0] : null;
  const s = split(pay.amount, m.referred_by === "messiah", m.email);
  await q.query(`insert into earn_sales(payment_id,member_id,business_id,offer,member_cents,coach_cents,referrer_cents) values($1,$2,$3,$4,$5,$6,$7) on conflict(payment_id) do nothing`,
    [paymentId, m.id, b?.id ?? null, offer, s.member, s.coach, s.referrer]);
  if (!b) return;
  await q.query("update earn_businesses set status='sold',updated_at=now() where id=$1", [b.id]);
  // The website job is created from this record next, so Blake sees which business and what's broken.
  await q.query("update crm_leads set business_name=$2,website_or_social=$3,biggest_problem=$4,updated_at=now() where id=(select lead_id from crm_payments where id=$1)", [paymentId, b.name, b.website, b.problem]);
}

const balances = `select m.id,
  coalesce((select sum(s.member_cents) from earn_sales s join crm_payments p on p.id=s.payment_id where s.member_id=m.id and p.status='paid'),0)::int
  + coalesce((select sum(cents) from earn_intro_pay where member_id=m.id and status='paid'),0)::int earned,
  coalesce((select sum(cents) from earn_payouts where member_id=m.id),0)::int paid from earn_members m`;
export async function desk(q: Queryable, m: Member): Promise<DeskData> {
  const [money, sales, businesses, address] = await Promise.all([
    q.query(balances + " where m.id=$1", [m.id]),
    q.query(`select s.created_at,s.offer,s.member_cents,p.amount,p.status,coalesce(b.name,'Your link') business from earn_sales s join crm_payments p on p.id=s.payment_id
      left join earn_businesses b on b.id=s.business_id where s.member_id=$1 order by s.created_at desc limit 200`, [m.id]),
    q.query("select * from earn_businesses where member_id=$1 order by (status in ('do_not_contact','not_interested','sold')),updated_at desc limit 300", [m.id]),
    q.query("select value from team_settings where key='mailing_address'"),
  ]);
  const { earned, paid } = money.rows[0];
  return {
    name: m.name, code: m.code, pct: Math.round((isTeamEmail(m.email) ? SHARE.team : SHARE.member) * 100), trained: m.trained, paused: m.status !== "active", earned, paid, owed: Math.max(0, earned - paid), owedBack: Math.max(0, paid - earned),
    sales: sales.rows.map(r => ({ date: new Date(r.created_at).toISOString(), offer: r.offer, business: r.business, cents: r.amount, refunded: r.status !== "paid" })),
    businesses: businesses.rows.map((r): Business => ({ id: r.id, name: r.name, website: r.website, phone: r.phone, email: r.email, zone: r.time_zone, problem: r.problem, mayText: r.may_text, mayEmail: r.may_email, status: r.status as Status })),
    mailingAddress: address.rows[0]?.value ?? "", demo: false,
  };
}

export type EarnerRow = { id: string; name: string; email: string; city: string; why: string; status: string; trained: boolean; referred: boolean; sales: number; earned: number; paid: number; coach: number; referrer: number };
export async function ownerList(q: Queryable, p: Partner): Promise<EarnerRow[]> {
  owner(p);
  return (await q.query(`select m.*,x.earned,x.paid,coalesce(t.n,0)::int n,coalesce(t.coach,0)::int coach,coalesce(t.referrer,0)::int referrer from earn_members m join (${balances}) x on x.id=m.id
    left join (select s.member_id,count(*) n,sum(s.coach_cents) coach,sum(s.referrer_cents) referrer from earn_sales s join crm_payments p on p.id=s.payment_id where p.status='paid' group by 1) t on t.member_id=m.id
    order by (m.status='applied') desc,m.created_at desc limit 500`)).rows.map(r => ({
    id: r.id, name: r.name, email: r.email, city: r.city, why: r.why, status: r.status, trained: r.trained_at != null, referred: r.referred_by === "messiah",
    sales: r.n, earned: r.earned, paid: r.paid, coach: r.coach, referrer: r.referrer,
  }));
}
export async function ownerAction(q: Queryable, p: Partner, input: Record<string, unknown>) {
  owner(p);
  const m = (await q.query("select * from earn_members where id=$1 for update", [textInput(input.id, "Person", true, 80)])).rows[0];
  must(m, "Person not found.", 404);
  if (input.action === "approve") {
    must(m.status === "applied" || m.status === "paused", "Already active or removed.", 409);
    await q.query("update earn_members set status='active',approved_at=coalesce(approved_at,now()),approved_by=coalesce(approved_by,$2) where id=$1", [m.id, p.id]);
    return { ok: true, token: await issueLink(q, m.id, "7 days") };
  }
  if (input.action === "pause" || input.action === "remove") {
    must(m.status !== "removed", "Already removed.", 409);
    await q.query("update earn_members set status=$2 where id=$1", [m.id, input.action === "pause" ? "paused" : "removed"]);
    if (input.action === "remove") for (const t of ["earn_sessions", "earn_login_tokens"]) await q.query(`delete from ${t} where member_id=$1`, [m.id]);
    return { ok: true };
  }
  if (input.action === "payout") {
    const { earned, paid } = (await q.query(balances + " where m.id=$1", [m.id])).rows[0];
    must(Number.isSafeInteger(input.cents) && (input.cents as number) > 0 && (input.cents as number) <= earned - paid, "That's more than they're owed.");
    await q.query("insert into earn_payouts(id,member_id,cents,recorded_by) values($1,$2,$3,$4)", [randomUUID(), m.id, input.cents, p.id]);
    return { ok: true };
  }
  throw new Fault("Unknown action.");
}
