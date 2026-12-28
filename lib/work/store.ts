import { randomBytes, randomInt, randomUUID } from "node:crypto";
import { importLeadFile, leadCounts, leadForLink, releaseLeads, type LeadCounts } from "./leads";
import { storeLead, type LeadInput } from "../acquisition/leads";
import { must } from "../earn/must";
import { websiteInput } from "../earn/store";
import type { Queryable } from "../payments";
import { digest, emailInput } from "../team/auth";
import { Fault, owner, textInput } from "../team/domain";
import { quotePaymentLink } from "../team/payment-links";
import { contactKeys, saveQuote, scopedDeal } from "../team/store";
import type { Deal, Lead, Partner } from "../team/types";
import { BOARD_TERMS, eraseBoard } from "./board";
import { DAILY_LINKS, JOBS, LINK_DAYS, RATE_BPS, WORK_TERMS, introLink, introResumeLine, jobOf, type IntroStatus, type JobKind, type PayOffer } from "./catalog";

const secret = (n = 32) => randomBytes(n).toString("base64url");
const letters = "abcdefghjkmnpqrstuvwxyz23456789";
const memberCode = () => "wi-" + Array.from({ length: 8 }, () => letters[randomInt(letters.length)]).join("");
const PAUSED_KEY = "way-in-jobs-full";

export type WorkMember = { id: string; name: string; email: string; status: string };

// ---- Joining and signing in. Open to any adult: a bad lead costs nothing, so there's no tryout.
export async function join(q: Queryable, input: Record<string, unknown>) {
  must(input.adult === true && input.terms === true, "Confirm you're 18 or older and agree to the rules.");
  const name = textInput(input.name, "Name", true, 120), email = emailInput(input.email);
  await q.query(`insert into earn_members(id,code,name,email,referred_by,status,terms_version) values($1,$2,$3,$4,$5,'active',$6)
    on conflict(email) do update set status=case when earn_members.status='applied' then 'active' else earn_members.status end`,
    [randomUUID(), memberCode(), name, email, String(input.invite ?? "").trim().toLowerCase() === "messiah" ? "messiah" : null, WORK_TERMS]);
  // Joining for the job board records only that. Selling has its own rules to agree to.
  if (input.for === "board") {
    await q.query("update earn_members set terms_version=$2 where email=$1 and terms_version=$3 and created_at=now()", [email, BOARD_TERMS, WORK_TERMS]);
    await q.query("insert into board_members(member_id,terms_version) select id,$2 from earn_members where email=$1 and created_at=now() on conflict do nothing", [email, BOARD_TERMS]);
  }
  return newCode(q, email);
}
// Returns null for unknown emails. The caller answers the same either way.
export async function newCode(q: Queryable, rawEmail: unknown) {
  const email = emailInput(rawEmail);
  const m = (await q.query("select id from earn_members where email=$1 and status in ('active','paused')", [email])).rows[0];
  if (!m) return null;
  const code = String(randomInt(1_000_000)).padStart(6, "0");
  await q.query("delete from earn_login_tokens where member_id=$1", [m.id]);
  await q.query("insert into earn_login_tokens(token_hash,member_id,expires_at) values($1,$2,now()+interval '10 minutes')", [digest(`${email}:${code}`), m.id]);
  return { email, code };
}
export async function verify(q: Queryable, input: Record<string, unknown>) {
  const email = emailInput(input.email), code = textInput(input.code, "Code", true, 6);
  const row = (await q.query(`delete from earn_login_tokens t using earn_members m where t.token_hash=$1 and t.expires_at>now() and m.id=t.member_id
    and m.email=$2 and m.status in ('active','paused') returning t.member_id`, [digest(`${email}:${code}`), email])).rows[0];
  must(row, "That code is wrong or expired.", 401);
  const session = secret();
  await q.query("insert into earn_sessions(token_hash,member_id,expires_at) values($1,$2,now()+interval '90 days')", [digest(session), row.member_id]);
  return { session };
}
export async function workMember(q: Queryable, session: string | null): Promise<WorkMember> {
  const row = session && session.length < 200 ? (await q.query(`select m.id,m.name,m.email,m.status from earn_sessions s join earn_members m on m.id=s.member_id
    where s.token_hash=$1 and s.expires_at>now() and m.status in ('active','paused')`, [digest(session)])).rows[0] : null;
  must(row, "Please sign in again.", 401);
  return row as WorkMember;
}
export async function agreeIntro(q: Queryable, m: WorkMember, input: Record<string, unknown>) {
  must(input.adult === true && input.terms === true, "Confirm you're 18 or older and agree to the rules.");
  await q.query("update earn_members set terms_version=$2,terms_at=now() where id=$1", [m.id, WORK_TERMS]);
  return { ok: true };
}
export const endSession = (q: Queryable, session: string) => q.query("delete from earn_sessions where token_hash=$1", [digest(session)]);

// ---- The list of jobs
export async function jobList(q: Queryable) {
  const full = fullJobs((await q.query("select value from team_settings where key=$1", [PAUSED_KEY])).rows[0]?.value);
  return publicJobs(full);
}
export const publicJobs = (full: JobKind[] = []) => JOBS.map(j => ({ id: j.id, title: j.title, look: j.look, sells: j.sells, from: j.from, spot: j.spot, skip: j.skip, message: j.message, answers: j.answers,
  offers: j.offers.map(({ pay, ...o }) => ({ ...o, payNow: !!pay })), full: full.includes(j.id) }));
const fullJobs = (value: unknown): JobKind[] => String(value ?? "").split(",").filter((id): id is JobKind => !!jobOf(id));

// ---- What the person sees
const totals = `select coalesce((select sum(cents) from earn_intro_pay where member_id=$1 and status='paid'),0)::int
  + coalesce((select sum(s.member_cents) from earn_sales s join crm_payments p on p.id=s.payment_id where s.member_id=$1 and p.status='paid'),0)::int earned,
  coalesce((select sum(cents) from earn_payouts where member_id=$1),0)::int paid`;
const introRows = `select i.*, coalesce(x.cents,0)::int cents, coalesce(x.amount,0)::int amount, coalesce(x.any_refund,false) any_refund from earn_intros i
  left join (select intro_id, sum(cents) filter(where status='paid') cents, sum(amount) filter(where status='paid') amount, bool_or(status='refunded') any_refund from earn_intro_pay group by 1) x on x.intro_id=i.id`;
const shownStatus = (r: Record<string, unknown>) => (r.amount as number) > 0 ? "paid" as const : r.any_refund ? "refunded" as const : r.status as IntroStatus;

export async function overview(q: Queryable, m: WorkMember, origin?: string) {
  const [money, intros] = await Promise.all([q.query(totals, [m.id]), q.query(introRows + " where i.member_id=$1 order by i.created_at desc limit 300", [m.id])]);
  const { earned, paid } = money.rows[0], real = intros.rows.filter(r => r.cents > 0);
  return {
    name: m.name, email: m.email, paused: m.status !== "active", earned, paid, owed: Math.max(0, earned - paid), owedBack: Math.max(0, paid - earned),
    resumeLine: introResumeLine(real.length, real.reduce((n, r) => n + r.amount, 0)),
    intros: intros.rows.map(r => ({
      id: r.id as string, job: r.job as string, status: shownStatus(r), known: r.known as boolean, teamClosed: r.team_closed as boolean, earned: r.cents as number, link: introLink(r.code, origin),
      createdAt: new Date(r.created_at).toISOString(), expired: r.status === "waiting" && Date.now() - new Date(r.created_at).getTime() > LINK_DAYS * 86400000,
    })),
  };
}
export async function createIntro(q: Queryable, m: WorkMember, input: Record<string, unknown>, origin?: string) {
  must((await q.query("select 1 from earn_members where id=$1 and terms_version<>$2", [m.id, BOARD_TERMS])).rows[0], "Agree to the selling rules first.", 428);
  must(m.status === "active", "New sales are paused on your account. Contact Blake.", 403);
  const job = (await jobList(q)).find(j => j.id === input.job);
  must(job, "Pick something from the list.");
  must(!job.full, "This is full right now. Try another one.", 409);
  // The app makes the id, so a retry after a dropped connection can't make a second link.
  const id = textInput(input.id, "Link", true, 36).toLowerCase();
  must(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id), "Try that again.");
  const before = (await q.query("select member_id,code from earn_intros where id=$1", [id])).rows[0];
  if (before) { must(before.member_id === m.id, "Try that again.", 409); return { id, link: introLink(before.code, origin) }; }
  const today = (await q.query("select count(*)::int n from earn_intros where member_id=$1 and created_at>now()-interval '24 hours'", [m.id])).rows[0].n;
  must(today < DAILY_LINKS, `That's ${DAILY_LINKS} for today. Give those people time to answer.`, 429);
  const lead = input.lead === undefined || input.lead === null ? null : await leadForLink(q, m, input.lead, job.id);
  const code = secret(18);
  await q.query("insert into earn_intros(id,code,member_id,job,rate_bps) values($1,$2,$3,$4,$5)", [id, code, m.id, job.id, RATE_BPS]);
  if (lead) await q.query("update earn_leads set intro_id=$2,worked_at=now() where id=$1", [lead, id]);
  return { id, link: introLink(code, origin) };
}
export async function closeMember(q: Queryable, m: WorkMember) {
  const { earned, paid } = (await q.query(totals, [m.id])).rows[0];
  await eraseBoard(q, m.id); await releaseLeads(q, m.id);
  // Sign-ins and unanswered links go. Sales a customer said yes to, and money records, stay without the name.
  for (const t of ["earn_sessions", "earn_login_tokens"]) await q.query(`delete from ${t} where member_id=$1`, [m.id]);
  await q.query("delete from earn_intros where member_id=$1 and status='waiting'", [m.id]);
  // Someone still owed money keeps their contact details until they're paid.
  if (earned > paid) await q.query("update earn_members set status='removed' where id=$1", [m.id]);
  else await q.query("update earn_members set status='removed',name='Deleted account',email=$2,city='',why='' where id=$1", [m.id, `deleted-${m.id}@invalid.example`]);
  return { ok: true, owed: Math.max(0, earned - paid) };
}

// ---- What the customer sees. They type their own details, so nobody hands over someone else's.
export async function openIntro(q: Queryable, code: string) {
  if (!/^[A-Za-z0-9_-]{20,60}$/.test(code)) return null;
  const r = (await q.query(`select i.id,i.job,i.status,i.partner_id,m.name member,exists(select 1 from crm_payments p where p.id=any(i.linked_payments) and p.status='paid') paid from earn_intros i join earn_members m on m.id=i.member_id
    where i.code=$1 and (i.status<>'waiting' or i.created_at>now()-make_interval(days=>$2)) and m.status in ('active','paused')`, [code, LINK_DAYS])).rows[0];
  const job = jobOf(r?.job);
  return r && job ? { from: String(r.member).trim().split(/\s+/)[0], job, answered: r.status !== "waiting", paid: r.paid as boolean,
    // They can pay right on the link, unless they said no, already paid, or Jayvon has taken it over.
    offers: r.status === "waiting" || r.status === "closed" || r.partner_id || r.paid ? [] : job.offers.filter(o => o.pay) } : null;
}
/** The sale belongs to this link from the moment checkout opens. Only a cleared payment earns anything. */
export async function payIntro(q: Queryable, code: string, offer: unknown, checkout: (offer: PayOffer) => Promise<{ id: string; checkoutUrl?: string | null }>) {
  const open = await openIntro(q, code), pick = open?.offers.find(o => o.pay === offer);
  must(pick?.pay, "This can't be paid here. Email blake@koinophobialabs.com.", 409);
  const made = await checkout(pick.pay);
  must(made.checkoutUrl, "We couldn't open checkout. Try again in a few minutes.", 503);
  await q.query("update earn_intros set linked_payments=array_append(linked_payments,$2::uuid),updated_at=now() where code=$1", [code, made.id]);
  return made.checkoutUrl;
}
export async function answerIntro(q: Queryable, code: string, input: Record<string, unknown>) {
  const open = await openIntro(q, code);
  must(open, "This link has expired. Ask your friend for a new one.", 410);
  must(!open.answered, "This was already sent. Blake has it.", 409);
  const i = (await q.query("select i.*,m.email member_email from earn_intros i join earn_members m on m.id=i.member_id where i.code=$1 for update of i", [code])).rows[0];
  must(i.status === "waiting", "This was already sent. Blake has it.", 409);
  if (input.no === true) { await q.query("update earn_intros set status='closed',updated_at=now() where id=$1", [i.id]); return { ok: true, lead: null }; }
  must(input.contact === true, "Check the box so we're allowed to contact you.");
  const person = {
    name: textInput(input.name, "Name", true, 120), email: emailInput(input.email), phone: textInput(input.phone, "Phone", false, 40),
    need: textInput(input.need, "What you need", true, 2000), timing: textInput(input.timing, "When", false, 60) || "Not sure yet",
    website: open.job.needsSite || String(input.website ?? "").trim() ? websiteInput(input.website) : "",
  };
  must(!person.phone || /^[+\d().\s-]{7,30}$/.test(person.phone), "Check the phone number.");
  must(person.email !== i.member_email, "You can't sell to yourself.");
  // The first person to bring them in counts. Someone we already knew is still welcome, but no commission is owed.
  const keys = contactKeys(person);
  const known = Boolean((await q.query("select 1 from crm_leads where lower(email)=$1 limit 1", [person.email])).rows[0]
    || (await q.query("select 1 from earn_intros where person_email=$1 and id<>$2 limit 1", [person.email, i.id])).rows[0]
    || ((await q.query("select email,phone,website from team_leads")).rows as Lead[]).some(l => contactKeys(l).some(k => keys.includes(k))));
  const lead: LeadInput = {
    source: "Way In sale", name: person.name, businessName: person.website ? new URL(person.website).hostname.replace(/^www\./, "") : person.name, email: person.email, phone: person.phone,
    websiteOrSocial: person.website || "Not provided", industry: "Not provided", serviceInterest: open.job.title, timeline: person.timing, biggestProblem: person.need,
    notes: `Way In: ${open.from} is selling this.${known ? " We already knew this person, so no commission is owed." : ""}`,
  };
  const saved = await storeLead(lead, `way-in-intro:${i.id}`, q as Parameters<typeof storeLead>[2]);
  await q.query(`update earn_intros set status='yes',said_yes_at=now(),updated_at=now(),known=$2,person_name=$3,person_email=$4,person_phone=$5,website=$6,need=$7,timing=$8,crm_lead_id=$9 where id=$1`,
    [i.id, known, person.name, person.email, person.phone, person.website, saved.lead.biggestProblem, person.timing, saved.lead.id]);
  return { ok: true, lead: { ...saved.lead } };
}

// ---- The team dashboard. Blake sees everything. Jayvon sees what Blake gave him.
export type DeskIntro = {
  id: string; job: string; title: string; status: ReturnType<typeof shownStatus>; known: boolean; teamClosed: boolean; from: string; name: string; email: string; phone: string; website: string;
  need: string; timing: string; saidYesAt: string | null; crmLead: string | null; partner: string | null; partnerId: string | null; canGive: boolean; paid: number; owed: number;
  quotes: { offer: string; link: string | null }[]; suggestions: { id: string; amount: number; at: string }[];
};
export type WorkDesk = {
  owner: boolean; leads: LeadCounts | null; intros: DeskIntro[]; jobs: { id: string; title: string; full: boolean }[]; partners: { id: string; name: string }[];
  people: { id: string; name: string; email: string; status: string; sent: number; yes: number; earned: number; paid: number; referred: boolean }[];
};
export async function workDesk(q: Queryable, p: Partner): Promise<WorkDesk> {
  must(p.active && (p.role === "owner" || p.role === "partner"), "Not found.", 404);
  const boss = p.role === "owner";
  const rows = (await q.query(introRows.replace("select i.*", "select i.*,m.name member,t.name partner_name").replace("from earn_intros i", "from earn_intros i join earn_members m on m.id=i.member_id left join team_partners t on t.id=i.partner_id")
    + " where i.said_yes_at is not null and ($1::text is null or i.partner_id=$1) order by (i.status='closed'),i.said_yes_at desc limit 300", [boss ? null : p.id])).rows;
  const deals = (await q.query("select * from team_deals where lead_id=any($1::text[]) order by created_at", [rows.map(r => r.team_lead_id).filter(Boolean)])).rows;
  // Someone may pay through a public page instead of their quote. Blake confirms the match by hand.
  const loose = boss ? (await q.query(`select p.id,p.amount,p.paid_at,lower(l.email) email from crm_payments p join crm_leads l on l.id=p.lead_id
    where p.status='paid' and lower(l.email)=any($1::text[]) and not exists(select 1 from earn_intro_pay x where x.payment_id=p.id)`, [rows.map(r => r.person_email)])).rows : [];
  const people = boss ? (await q.query(`select m.id,m.name,m.email,m.status,m.referred_by,count(i.id)::int sent,count(i.said_yes_at)::int yes,
    (select coalesce(sum(cents),0)::int from earn_intro_pay where member_id=m.id and status='paid') earned,(select coalesce(sum(cents),0)::int from earn_payouts where member_id=m.id) paid
    from earn_members m left join earn_intros i on i.member_id=m.id where m.terms_version=$1 or i.id is not null group by m.id order by m.created_at desc limit 500`, [WORK_TERMS])).rows : [];
  return {
    owner: boss, leads: boss ? await leadCounts(q) : null,
    intros: rows.map(r => ({
      id: r.id, job: r.job, title: jobOf(r.job)?.title ?? r.job, status: shownStatus(r), known: r.known, teamClosed: r.team_closed, from: r.member, name: r.person_name, email: r.person_email, phone: r.person_phone, website: r.website,
      need: r.need, timing: r.timing, saidYesAt: new Date(r.said_yes_at).toISOString(), crmLead: boss ? r.crm_lead_id : null, partner: r.partner_name ?? null, partnerId: r.partner_id, canGive: boss && !r.partner_id && r.status !== "closed" && !!jobOf(r.job)?.desk,
      paid: r.amount, owed: boss ? r.cents : 0,
      quotes: deals.filter(d => d.lead_id === r.team_lead_id && d.stage !== "Lost").map(d => ({ offer: d.services.join(", "), link: quotePaymentLink(d as unknown as Deal) })),
      suggestions: r.known ? [] : loose.filter(x => x.email === r.person_email && new Date(x.paid_at) >= new Date(r.said_yes_at)).map(x => ({ id: x.id, amount: x.amount, at: new Date(x.paid_at).toISOString() })),
    })),
    jobs: (await jobList(q)).map(j => ({ id: j.id, title: j.title, full: j.full })),
    partners: boss ? (await q.query("select id,name from team_partners where role='partner' and active order by name")).rows as { id: string; name: string }[] : [],
    people: people.map(r => ({ id: r.id, name: r.name, email: r.email, status: r.status, sent: r.sent, yes: r.yes, earned: r.earned, paid: r.paid, referred: r.referred_by === "messiah" })),
  };
}
export async function workAction(q: Queryable, p: Partner, input: Record<string, unknown>) {
  must(p.active && (p.role === "owner" || p.role === "partner"), "Not found.", 404);
  if (input.action === "full") {
    owner(p);
    const job = jobOf(input.id); must(job, "Pick a job.");
    const full = new Set(fullJobs((await q.query("select value from team_settings where key=$1", [PAUSED_KEY])).rows[0]?.value));
    if (input.full === true) full.add(job.id); else full.delete(job.id);
    await q.query("insert into team_settings(key,value) values($1,$2) on conflict(key) do update set value=excluded.value", [PAUSED_KEY, [...full].join(",")]);
    return { ok: true };
  }
  if (input.action === "leads") return importLeadFile(q, p, input.leads);
  if (input.action === "resume") {
    owner(p);
    const back = await q.query("update earn_members set status='active' where id=$1 and status='paused' returning id", [textInput(input.id, "Person", true, 80)]);
    must(back.rows[0], "They aren't paused.", 409); return { ok: true };
  }
  const i = (await q.query("select * from earn_intros where id=$1 and said_yes_at is not null and ($2::text is null or partner_id=$2) for update", [textInput(input.id, "Sale", true, 80), p.role === "owner" ? null : p.id])).rows[0];
  must(i, "Sale not found.", 404);
  const set = (sql: string, ...v: unknown[]) => q.query(`update earn_intros set ${sql},updated_at=now() where id=$1`, [i.id, ...v]);
  if (input.action === "status") {
    must(["yes", "talking", "quoted", "closed"].includes(input.status as string), "Pick a status.");
    await set("status=$2", input.status); return { ok: true };
  }
  if (input.action === "quote") {
    must(i.team_lead_id, "Blake quotes this one.", 409);
    must(input.offer === "fix" || input.offer === "tune", "Pick The Fix or Site Tune-Up.");
    const { id } = await saveQuote(q, p, { lead_id: i.team_lead_id, services: [input.offer] });
    await set("status='quoted'");
    return { ok: true, link: quotePaymentLink(await scopedDeal(q, p, id)) };
  }
  owner(p);
  if (input.action === "give") {
    must(jobOf(i.job)?.desk, "You close this kind of work yourself.", 409); must(!i.team_lead_id, "Already given out.", 409);
    must(!(await q.query("select 1 from earn_intro_pay where intro_id=$1 and status='paid'", [i.id])).rows[0], "They already paid. This can't change now.", 409);
    const to = (await q.query("select id from team_partners where id=$1 and role='partner' and active", [input.partner])).rows[0]; must(to, "Pick an active partner.");
    const lead: Lead = { id: randomUUID(), partner_id: to.id, business: new URL(i.website).hostname.replace(/^www\./, ""), contact: i.person_name, phone: i.person_phone, email: i.person_email, website: i.website, channel: "Way In", notes: i.need, created_at: new Date().toISOString() };
    await q.query("insert into team_leads(id,partner_id,business,email,phone,website,data) values($1,$2,$3,$4,$5,$6,$7)", [lead.id, to.id, lead.business, lead.email, lead.phone, lead.website, lead]);
    // He's the one closing it now, so he gets his 40% and the person who sent the link gets nothing.
    await set("team_closed=true,partner_id=$2,team_lead_id=$3", to.id, lead.id); return { ok: true };
  }
  if (input.action === "team-closed") {
    must(!i.partner_id, "Jayvon has this one.", 409);
    // Once they've paid, the money is already the seller's.
    must(!(await q.query("select 1 from earn_intro_pay where intro_id=$1 and status='paid'", [i.id])).rows[0], "They already paid. This can't change now.", 409);
    await set("team_closed=$2", input.closed === true); return { ok: true };
  }
  if (input.action === "known") { await set("known=$2", input.known === true); return { ok: true }; }
  if (input.action === "link-payment") {
    const pay = (await q.query(`select p.id from crm_payments p join crm_leads l on l.id=p.lead_id where p.id::text=$1 and p.status='paid' and lower(l.email)=$2 and not exists(select 1 from earn_intro_pay x where x.payment_id=p.id)`, [input.payment, i.person_email])).rows[0];
    must(pay, "That payment doesn't match this person.", 409);
    await set("linked_payments=array_append(linked_payments,$2::uuid)", pay.id); return { ok: true };
  }
  throw new Fault("Unknown action.");
}
// Messiah's view: counts only. No rate is set for him, so no money is shown.
export async function inviteCounts(q: Queryable, who: "messiah") {
  return (await q.query("select count(distinct m.id)::int joined,count(i.said_yes_at)::int yes from earn_members m left join earn_intros i on i.member_id=m.id where m.referred_by=$1 and m.status in ('active','paused')", [who])).rows[0] as { joined: number; yes: number };
}
