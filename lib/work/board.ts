import { randomUUID } from "node:crypto";
import { must } from "../earn/must";
import type { Queryable } from "../payments";
import { owner, textInput } from "../team/domain";
import type { Partner } from "../team/types";
import type { WorkMember } from "./store";

export const BOARD_TERMS = "2026-12-26-board";
export const KINDS = ["contract", "one-time", "part-time"] as const;
export const UNITS = ["project", "hour", "week"] as const;
export const REASONS = ["Scam or fake", "Asks for money", "Discrimination or harassment", "Illegal or unsafe", "Something else"] as const;
const OPEN_DAYS = 45, DAILY_APPLIES = 20, OPEN_POSTS = 10;
type Input = Record<string, unknown>;
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
/** Who to email once the transaction has committed. Never carries message text. */
export type Notice = { email: string; subject: string; text: string };
// A job Blake has to look at before (or after) people can see it.
export type Waiting = { id: string; title: string; business: string; reported: boolean };
export type Result = { reply: object; notices?: Notice[]; waiting?: Waiting };

// ---- Contact details stay hidden until both sides agree.
const EMAIL = /[\w.+-]+\s*(?:@|\(at\)|\[at\])\s*[\w-]+\s*(?:\.|\(dot\)|\[dot\])\s*[a-z]{2,}/i;
const PHONE = /(?<![\d$,.])(?:\+?1[\s.-]*)?\(?\d{3}\)?[\s.-]*\d{3}[\s.-]*\d{4}(?!\d)/;
export const hasContact = (s: string) => EMAIL.test(s) || PHONE.test(s);
// A first filter for posts, profiles and messages. Reports and Blake's review catch the rest.
const ABUSE = /\b(?:n[i1!]gg(?:er|a)s?|f[a@]gg?[o0]ts?|k[i1]kes?|sp[i1]cs?|ch[i1]nks?|tr[a@]nn(?:y|ies)|wetbacks?|r[e3]tards?|cunts?|whores?|kill (?:yourself|you|her|him)|kys|nudes?|escorts?|onlyfans|sexual (?:favou?rs?|services?))\b/i;
const decent = (s: string) => { must(!ABUSE.test(s), "That has words we don't allow here. Please change it."); return s; };
const hide = (s: string) => s.replace(new RegExp(EMAIL, "gi"), "[hidden]").replace(new RegExp(PHONE, "g"), "[hidden]");
const open = (v: unknown, label: string, required: boolean, max: number) => {
  const s = textInput(v, label, required, max);
  must(!hasContact(s), `Leave phone numbers and emails out of ${label.toLowerCase()}. You can share them once you're both ready.`);
  return decent(s);
};
const list = (v: unknown, max: number, each: number) => Array.isArray(v) ? [...new Map(v.filter((x): x is string => typeof x === "string").map(x => x.replace(/\s+/g, " ").trim().slice(0, each)).filter(Boolean).reverse().map(x => [x.toLowerCase(), x])).values()].reverse().slice(0, max) : [];
const uuid = (v: unknown) => { const s = String(v ?? "").toLowerCase(); must(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(s), "Try that again."); return s; };
const pick = <T extends string>(v: unknown, from: readonly T[], message: string): T => { must(from.includes(v as T), message); return v as T; };

// ---- Matching: which of the skills a job asks for does this person show?
const words = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9+#.]+/g, " ").replace(/\.(?=\s|$)/g, "").trim()} `;
export function matched(asked: string[], person: { skills: string[]; headline?: string; experience?: string }) {
  const has = words([...person.skills, person.headline ?? "", person.experience ?? ""].join(" , "));
  return asked.filter(s => has.includes(words(s)));
}

// Postgres hands a date back as local midnight, so read it back in local time.
const day = (v: string | Date) => { const d = new Date(v); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, "0")).join("-"); };

// ---- Shapes the app reads
const jobView = (r: Row, me?: Row) => ({
  id: r.id as string, business: r.business, title: r.title, need: r.need, kind: r.kind, payMin: r.pay_min, payMax: r.pay_max, payUnit: r.pay_unit, remote: r.remote, place: r.place,
  skills: r.skills as string[], deadline: r.deadline ? day(r.deadline) : null, status: r.status, matched: me ? matched(r.skills, me as never) : [], application: r.application ?? null,
});
const first = (name: string) => String(name).trim().split(/\s+/)[0];
const live = "j.status='open' and j.opened_at>now()-make_interval(days=>" + OPEN_DAYS + ") and (j.deadline is null or j.deadline>=(now() at time zone 'America/Chicago')::date)";
const notBlocked = (a: string, b: string) => `not exists(select 1 from board_blocks b where (b.member_id=${a} and b.blocked_id=${b}) or (b.member_id=${b} and b.blocked_id=${a}))`;

export async function browse(q: Queryable, m: WorkMember | null, f: { text?: string; kind?: string; remote?: string; pay?: string; unit?: string }) {
  const me = m ? (await q.query("select skills,headline,experience from board_profiles where member_id=$1", [m.id])).rows[0] : undefined;
  const text = String(f.text ?? "").trim().slice(0, 80).toLowerCase(), pay = Math.max(0, Math.min(1e8, Math.round(Number(f.pay) || 0)));
  const rows = (await q.query(`select j.*,a.status application from board_jobs j join earn_members o on o.id=j.member_id and o.status='active'
    left join board_applications a on a.job_id=j.id and a.member_id=$1
    where ${live} and j.member_id is distinct from $1 and ($1::text is null or ${notBlocked("$1", "j.member_id")})
    and ($2='' or position($2 in lower(j.title||' '||j.need||' '||j.business||' '||j.place||' '||array_to_string(j.skills,' ')))>0)
    and ($3='' or j.kind=$3) and ($4='' or j.remote=($4='yes')) and ($5=0 or (j.pay_max>=$5 and j.pay_unit=$6)) order by j.opened_at desc limit 200`,
    [m?.id ?? null, text, KINDS.includes(f.kind as never) ? f.kind : "", f.remote === "yes" || f.remote === "no" ? f.remote : "", pay, UNITS.includes(f.unit as never) ? f.unit : "project"])).rows;
  const jobs = rows.map(r => jobView(r, me)), fit = (j: (typeof jobs)[number]) => j.skills.length ? j.matched.length / j.skills.length : 0;
  return { jobs: me ? jobs.sort((a, b) => fit(b) - fit(a)) : jobs };
}

const appRows = `select a.*,j.title,j.business,j.member_id owner_id,j.status job_status,p.name person_name,p.email person_email,o.email owner_email,o.name owner_name,
  (select count(*)::int from board_messages x where x.application_id=a.id and x.sender_id<>$1 and x.read_at is null) unread
  from board_applications a join board_jobs j on j.id=a.job_id join earn_members p on p.id=a.member_id join earn_members o on o.id=j.member_id`;
const appView = (r: Row, me: string) => {
  const mine = r.member_id === me, both = r.person_shares && r.business_shares;
  return {
    id: r.id as string, jobId: r.job_id, title: r.title, with: mine ? r.business : both ? r.person_name : first(r.person_name), mine, status: r.status, note: r.note, resume: r.resume ?? null, unread: r.unread,
    iShare: mine ? r.person_shares : r.business_shares, theyShare: mine ? r.business_shares : r.person_shares, contact: both ? (mine ? r.owner_email : r.person_email) : null,
  };
};
export async function mine(q: Queryable, m: WorkMember) {
  const [terms, profile, jobs, apps] = await Promise.all([
    q.query("select emails from board_members where member_id=$1 and terms_version=$2", [m.id, BOARD_TERMS]), q.query("select * from board_profiles where member_id=$1", [m.id]),
    q.query("select * from board_jobs j where member_id=$1 order by created_at desc limit 50", [m.id]),
    q.query(`${appRows} where (a.member_id=$1 or (j.member_id=$1 and a.status<>'withdrawn')) and ${notBlocked("a.member_id", "j.member_id")} order by a.updated_at desc limit 300`, [m.id]),
  ]);
  const p = profile.rows[0], own = apps.rows.map(r => appView(r, m.id));
  return {
    agreed: !!terms.rows[0], emails: terms.rows[0]?.emails ?? true,
    profile: p ? { headline: p.headline, about: p.about, skills: p.skills, experience: p.experience, links: p.links, availability: p.availability, place: p.place, remote: p.remote, visible: p.visible } : null,
    jobs: jobs.rows.map(r => jobView(r)), applications: own, unread: own.reduce((n, a) => n + a.unread, 0),
  };
}
export async function people(q: Queryable, m: WorkMember, jobId: unknown) {
  const j = (await q.query("select * from board_jobs where id=$1 and member_id=$2 and status='open'", [uuid(jobId), m.id])).rows[0];
  must(j, "Job not found.", 404);
  const rows = (await q.query(`select p.*,m.name from board_profiles p join earn_members m on m.id=p.member_id and m.status='active' where p.visible and p.member_id<>$1 and ${notBlocked("$1", "p.member_id")}
    and not exists(select 1 from board_applications a where a.job_id=$2 and a.member_id=p.member_id) and ($3 or p.remote or p.place<>'') order by p.updated_at desc limit 1000`, [m.id, j.id, j.remote])).rows;
  return { people: rows.map(r => ({ id: r.member_id as string, name: first(r.name), headline: r.headline, about: r.about, skills: r.skills, availability: r.availability, place: r.place, remote: r.remote, matched: matched(j.skills, r as never) }))
    .filter(r => r.matched.length > 0).sort((a, b) => b.matched.length - a.matched.length).slice(0, 30) };
}
async function application(q: Queryable, m: WorkMember, id: unknown, lock = false) {
  const r = (await q.query(`${appRows} where a.id=$2 and (a.member_id=$1 or j.member_id=$1)${lock ? " for update of a" : ""}`, [m.id, uuid(id)])).rows[0];
  must(r, "Not found.", 404);
  return r as Row;
}
const isBlocked = async (q: Queryable, a: string, b: string) => !!(await q.query("select 1 from board_blocks where (member_id=$1 and blocked_id=$2) or (member_id=$2 and blocked_id=$1)", [a, b])).rows[0];
export async function thread(q: Queryable, m: WorkMember, id: unknown) {
  const r = await application(q, m, id);
  must(!(await isBlocked(q, r.member_id, r.owner_id)), "Not found.", 404);
  const rows = (await q.query("select id,sender_id,body,created_at from board_messages where application_id=$1 order by created_at desc,id limit 200", [r.id])).rows.reverse();
  await q.query("update board_messages set read_at=now() where application_id=$1 and sender_id<>$2 and read_at is null", [r.id, m.id]);
  return { application: { ...appView(r, m.id), unread: 0 }, messages: rows.map(x => ({ id: x.id as string, mine: x.sender_id === m.id, body: x.body, at: new Date(x.created_at).toISOString() })) };
}

// ---- Everything someone can do
const notify = async (q: Queryable, member: string, email: string, subject: string, text: string): Promise<Notice[]> =>
  (await q.query("select 1 from board_members where member_id=$1 and emails", [member])).rows[0] ? [{ email, subject, text: text + "\n\nOpen Way In, then Earn. You can turn these emails off in your Earn account." }] : [];

export async function boardAction(q: Queryable, m: WorkMember, action: string, input: Input): Promise<Result | null> {
  if (action === "agree") {
    must(input.adult === true && input.terms === true, "Confirm you're 18 or older and agree to the rules.");
    await q.query("insert into board_members(member_id,terms_version) values($1,$2) on conflict(member_id) do update set terms_version=excluded.terms_version,agreed_at=now()", [m.id, BOARD_TERMS]);
    return { reply: { ok: true } };
  }
  if (!["profile", "emails", "post", "close", "apply", "invite", "status", "message", "share", "report", "block"].includes(action)) return null;
  must((await q.query("select 1 from board_members where member_id=$1 and terms_version=$2", [m.id, BOARD_TERMS])).rows[0], "Agree to the job board rules first.", 428);
  // Someone who's paused can still turn things off, report and block.
  if (!["emails", "close", "report", "block"].includes(action)) must(m.status === "active", "Your account is paused. Contact Blake.", 403);
  const ok: Result = { reply: { ok: true } };

  if (action === "emails") { await q.query("update board_members set emails=$2 where member_id=$1", [m.id, input.on === true]); return ok; }
  if (action === "profile") {
    const links = list(input.links, 5, 300);
    for (const l of links) { let u: URL | null = null; try { u = new URL(l); } catch { /* checked below */ } must(u && u.protocol === "https:" && u.hostname.includes(".") && !u.username, "Links must start with https://"); }
    const skills = list(input.skills, 20, 40); must(skills.length, "Add at least one skill.");
    must(!skills.some(hasContact), "Leave phone numbers and emails out of your skills."); decent(skills.join(" , "));
    const v = [m.id, open(input.headline, "Headline", true, 100), open(input.about, "About you", false, 1200), skills, open(input.experience, "Experience", false, 3000), links, open(input.availability, "Availability", false, 100), open(input.place, "Place", false, 80), input.remote === true, input.visible === true];
    await q.query(`insert into board_profiles(member_id,headline,about,skills,experience,links,availability,place,remote,visible) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
      on conflict(member_id) do update set headline=excluded.headline,about=excluded.about,skills=excluded.skills,experience=excluded.experience,links=excluded.links,availability=excluded.availability,place=excluded.place,remote=excluded.remote,visible=excluded.visible,updated_at=now()`, v);
    return ok;
  }
  if (action === "post") {
    const id = uuid(input.id), before = (await q.query("select member_id from board_jobs where id=$1", [id])).rows[0];
    if (before) { must(before.member_id === m.id, "Try that again.", 409); return ok; }
    must((await q.query("select count(*)::int n from board_jobs where member_id=$1 and status in ('review','open')", [m.id])).rows[0].n < OPEN_POSTS, `You can have ${OPEN_POSTS} jobs open at once.`, 429);
    const min = Number(input.payMin), max = Number(input.payMax || input.payMin);
    must(Number.isInteger(min) && Number.isInteger(max) && min >= 100 && max >= min && max <= 1e8, "Say what it pays. Every job here shows its pay.");
    const remote = input.remote === true, place = open(input.place, "Place", !remote, 80), deadline = String(input.deadline ?? "").trim() || null;
    must(!deadline || (/^\d{4}-\d{2}-\d{2}$/.test(deadline) && !Number.isNaN(Date.parse(deadline)) && Date.parse(deadline) > Date.now() - 86400000), "Pick a deadline that hasn't passed.");
    const skills = list(input.skills, 10, 40); must(skills.length, "Add at least one skill."); must(!skills.some(hasContact), "Leave phone numbers and emails out of the skills."); decent(skills.join(" , "));
    const made = await q.query("insert into board_jobs(id,member_id,business,title,need,kind,pay_min,pay_max,pay_unit,remote,place,skills,deadline) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id,title,business",
      [id, m.id, open(input.business, "Business name", true, 80), open(input.title, "Title", true, 80), open(input.need, "What you need", true, 3000), pick(input.kind, KINDS, "Pick the kind of work."), min, max, pick(input.payUnit, UNITS, "Pick how it pays."), remote, place, skills, deadline]);
    return { ...ok, waiting: { ...made.rows[0], reported: false } as Waiting };
  }
  if (action === "close") {
    const r = await q.query("update board_jobs set status='closed',updated_at=now() where id=$1 and member_id=$2 and status in ('review','open') returning id", [uuid(input.id), m.id]);
    must(r.rows[0], "That job is already closed.", 409); return ok;
  }
  if (action === "apply" || action === "invite") {
    const j = (await q.query(`select j.*,o.email owner_email from board_jobs j join earn_members o on o.id=j.member_id and o.status='active' where j.id=$1 and ${live} for update of j`, [uuid(input.job)])).rows[0];
    must(j, "That job is closed.", 410);
    if (action === "invite") {
      must(j.member_id === m.id, "Job not found.", 404);
      const to = (await q.query("select m.id,m.email from earn_members m join board_profiles p on p.member_id=m.id and p.visible where m.id=$1 and m.status='active' and m.id<>$2", [String(input.person ?? ""), m.id])).rows[0];
      must(to && !(await isBlocked(q, m.id, to.id)), "They aren't looking right now.", 409);
      must((await q.query("select count(*)::int n from board_applications where job_id=$1 and status='invited'", [j.id])).rows[0].n < 20, "That's enough invitations for this job. Give people time to answer.", 429);
      const made = await q.query("insert into board_applications(id,job_id,member_id,status) values($1,$2,$3,'invited') on conflict do nothing returning id", [randomUUID(), j.id, to.id]);
      return { ...ok, notices: made.rows[0] ? await notify(q, to.id, to.email, "You're invited to apply on Way In", `${j.business} thinks you fit "${j.title}".`) : [] };
    }
    must(j.member_id !== m.id, "This is your own job."); must(!(await isBlocked(q, m.id, j.member_id)), "That job is closed.", 410);
    must((await q.query("select count(*)::int n from board_applications where member_id=$1 and status<>'invited' and created_at>now()-interval '24 hours'", [m.id])).rows[0].n < DAILY_APPLIES, `That's ${DAILY_APPLIES} for today. Come back tomorrow.`, 429);
    const r = input.resume && typeof input.resume === "object" ? input.resume as Input : null; must(r, "Add a resume first.");
    // Contact lines never leave with the resume. Anything that slips into the text is blanked.
    const clean = (v: unknown, max: number) => hide(typeof v === "string" ? v.trim().slice(0, max) : "");
    const resume = { headline: clean(r.headline, 160), summary: clean(r.summary, 2000), skills: list(r.skills, 40, 60).map(hide), experience: (Array.isArray(r.experience) ? r.experience as Input[] : []).slice(0, 12).map(e => ({ title: clean(e?.title, 120), employer: clean(e?.employer, 120), dates: clean(e?.dates, 60), bullets: list(e?.bullets, 10, 400).map(hide) })), education: list(r.education, 8, 200).map(hide) };
    must(resume.summary || resume.skills.length || resume.experience.length, "Your resume is empty. Add to it first.");
    const made = await q.query(`insert into board_applications(id,job_id,member_id,note,resume) values($1,$2,$3,$4,$5) on conflict(job_id,member_id) do update set note=excluded.note,resume=excluded.resume,status='sent',updated_at=now()
      where board_applications.status in ('invited','withdrawn') returning id`, [randomUUID(), j.id, m.id, open(input.note, "Your note", false, 1000), resume]);
    must(made.rows[0], "You already applied.", 409);
    return { reply: { ok: true, id: made.rows[0].id }, notices: await notify(q, j.member_id, j.owner_email, `Someone applied: ${j.title}`, `You have a new person to look at for "${j.title}".`) };
  }
  if (action === "report" || action === "block") {
    // Either a job, or the other person in an application.
    const a = input.application ? await application(q, m, input.application) : null;
    const j = a ? null : (await q.query("select id,member_id from board_jobs where id=$1 and opened_at is not null", [uuid(input.job)])).rows[0];
    const about = a ? (a.member_id === m.id ? a.owner_id : a.member_id) : j?.member_id; must(about && about !== m.id, "Not found.", 404);
    if (action === "block") { await q.query("insert into board_blocks(member_id,blocked_id) values($1,$2) on conflict do nothing", [m.id, about]); return ok; }
    await q.query("insert into board_reports(id,reporter_id,about_id,job_id,application_id,reason,note) values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing",
      [randomUUID(), m.id, about, j?.id ?? null, a?.id ?? null, pick(input.reason, REASONS, "Pick a reason."), textInput(input.note, "Note", false, 1000)]);
    // Three different people reporting one job hides it until Blake looks.
    const hidden = j ? (await q.query("update board_jobs set status='review',updated_at=now() where id=$1 and status='open' and (select count(distinct reporter_id) from board_reports where job_id=$1 and status='open')>=3 returning id,title,business", [j.id])).rows[0] : null;
    return hidden ? { ...ok, waiting: { ...hidden, reported: true } as Waiting } : ok;
  }
  const a = await application(q, m, input.application, true), person = a.member_id === m.id, other = person ? { id: a.owner_id, email: a.owner_email } : { id: a.member_id, email: a.person_email };
  must(!(await isBlocked(q, a.member_id, a.owner_id)), "Not found.", 404);
  if (action === "status") {
    const to = String(input.status);
    must(person ? to === "withdrawn" && a.status !== "withdrawn" : ["talking", "hired", "declined"].includes(to) && ["sent", "talking", "hired", "declined"].includes(a.status), "You can't do that right now.", 409);
    await q.query("update board_applications set status=$2,updated_at=now() where id=$1", [a.id, to]);
    return { ...ok, notices: !person && to !== a.status ? await notify(q, other.id, other.email, `Update: ${a.title}`, `${a.business} updated your application for "${a.title}".`) : [] };
  }
  must(["sent", "talking", "hired"].includes(a.status), a.status === "invited" ? "Apply first, then you can talk." : "This conversation is closed.", 409);
  if (action === "share") { await q.query(`update board_applications set ${person ? "person_shares" : "business_shares"}=$2,updated_at=now() where id=$1`, [a.id, input.on === true]); return ok; }
  const body = decent(textInput(input.body, "Message", true, 2000));
  must((a.person_shares && a.business_shares) || !hasContact(body), "Phone numbers and emails stay hidden until you both tap Share contact.");
  const id = uuid(input.id), quiet = !!(await q.query("select 1 from board_messages where application_id=$1 and sender_id=$2 and read_at is null and created_at>now()-interval '1 hour'", [a.id, m.id])).rows[0];
  const made = await q.query("insert into board_messages(id,application_id,sender_id,body) values($1,$2,$3,$4) on conflict do nothing returning id", [id, a.id, m.id, body]);
  await q.query("update board_applications set status=case when status='sent' and $2 then 'talking' else status end,updated_at=now() where id=$1", [a.id, !person]);
  return { ...ok, notices: made.rows[0] && !quiet ? await notify(q, other.id, other.email, `New message: ${a.title}`, `You have a new message about "${a.title}".`) : [] };
}

// ---- Blake's desk: approve jobs, answer reports
export type BoardDesk = {
  jobs: (ReturnType<typeof jobView> & { by: string; email: string; reports: number })[]; reports: { id: string; reason: string; note: string; about: string; aboutId: string; from: string; job: string | null; messages: { by: string; body: string }[] }[];
  counts: { open: number; people: number; applications: number; hired: number };
};
export async function boardDesk(q: Queryable, p: Partner): Promise<BoardDesk> {
  owner(p);
  const jobs = (await q.query(`select j.*,m.name by,m.email by_email,(select count(*)::int from board_reports r where r.job_id=j.id and r.status='open') reports from board_jobs j join earn_members m on m.id=j.member_id where j.status in ('review','open') order by (j.status='open'),j.created_at limit 200`)).rows;
  const reports = (await q.query(`select r.*,a.name about_name,f.name from_name,j.title from board_reports r join earn_members a on a.id=r.about_id left join earn_members f on f.id=r.reporter_id left join board_applications x on x.id=r.application_id left join board_jobs j on j.id=coalesce(r.job_id,x.job_id) where r.status='open' order by r.created_at limit 100`)).rows;
  // Messages are private. Blake sees a conversation only when someone in it reports it.
  const said = (await q.query("select m.application_id,m.body,s.name from board_messages m join earn_members s on s.id=m.sender_id where m.application_id=any($1::text[]) order by m.created_at", [reports.map(r => r.application_id).filter(Boolean)])).rows;
  const c = (await q.query(`select (select count(*)::int from board_jobs j where ${live}) open,(select count(*)::int from board_profiles) people,(select count(*)::int from board_applications where status<>'invited') applications,(select count(*)::int from board_applications where status='hired') hired`)).rows[0];
  return {
    jobs: jobs.map(r => ({ ...jobView(r), by: r.by, email: r.by_email, reports: r.reports })), counts: c as BoardDesk["counts"],
    reports: reports.map(r => ({ id: r.id, reason: r.reason, note: r.note, about: r.about_name, aboutId: r.about_id, from: r.from_name ?? "Deleted account", job: r.title ?? null, messages: said.filter(x => x.application_id === r.application_id).slice(-30).map(x => ({ by: first(x.name), body: x.body })) })),
  };
}
export async function boardDeskAction(q: Queryable, p: Partner, input: Input): Promise<Result> {
  owner(p);
  if (input.action === "report-done") { await q.query("update board_reports set status='done' where id=$1", [textInput(input.id, "Report", true, 80)]); return { reply: { ok: true } }; }
  must(input.action === "job-open" || input.action === "job-remove", "Unknown action.");
  const up = input.action === "job-open", id = uuid(input.id);
  const r = (await q.query(`update board_jobs j set status=$2,opened_at=case when $2='open' then coalesce(opened_at,now()) else opened_at end,updated_at=now() from earn_members m where j.id=$1 and m.id=j.member_id and j.status=any($3) returning j.title,j.member_id,m.email`, [id, up ? "open" : "removed", up ? ["review"] : ["review", "open"]])).rows[0];
  must(r, "That job already changed.", 409);
  if (up) await q.query("update board_reports set status='done' where job_id=$1", [id]);
  return { reply: { ok: true }, notices: await notify(q, r.member_id, r.email, up ? `Your job is live: ${r.title}` : `Your job was taken down: ${r.title}`, up ? `"${r.title}" is open. People can apply now.` : `"${r.title}" doesn't fit the board's rules. Reply to this email if you think that's wrong.`) };
}
// Deleting an account takes the profile, posts, applications and messages with it.
export async function eraseBoard(q: Queryable, id: string) {
  for (const t of ["board_messages where sender_id", "board_applications where member_id", "board_jobs where member_id", "board_blocks where member_id", "board_profiles where member_id", "board_members where member_id"]) await q.query(`delete from ${t}=$1`, [id]);
  await q.query("delete from board_blocks where blocked_id=$1", [id]);
}
