import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import { Pool } from "pg";
import type { Partner } from "../lib/team/types";
import { boardAction, boardDesk, boardDeskAction, browse, hasContact, matched, mine, people, thread } from "../lib/work/board";
import { agreeIntro, closeMember, createIntro, join, verify, workMember } from "../lib/work/store";

test("contact details are spotted and pay isn't mistaken for them", () => {
  for (const s of ["call 312-555-0142", "(312) 555 0142", "3125550142", "me@mail.example", "me (at) mail (dot) com"]) assert.ok(hasContact(s), s);
  for (const s of ["$1,500 to $2,500", "10 to 20 hours a week", "Since 2019-2024", "Order 100000 flyers", "meet at 5. Then"]) assert.ok(!hasContact(s), s);
});
test("matching needs the whole skill, not part of a word", () => {
  assert.deepEqual(matched(["Java", "Photo editing", "C++"], { skills: ["JavaScript", "photo editing", "C++"] }), ["Photo editing", "C++"]);
  assert.deepEqual(matched(["Welding"], { skills: ["Paint"], experience: "Five years of welding." }), ["Welding"]);
});

const hasPostgres = (() => { try { execFileSync("initdb", ["--version"], { stdio: "ignore" }); return true; } catch { return false; } })();
test("a business posts, a person applies, they talk and share contacts, on real PostgreSQL", { skip: !hasPostgres }, async () => {
  const dir = mkdtempSync(path(tmpdir(), "way-in-board-pg-"));
  const net = createServer(); await new Promise<void>(r => net.listen(0, "127.0.0.1", r));
  const port = (net.address() as { port: number }).port; await new Promise<void>(r => net.close(() => r()));
  execFileSync("initdb", ["-D", dir, "-A", "trust", "-U", "postgres", "--no-locale", "-E", "UTF8"], { stdio: "ignore" });
  execFileSync("pg_ctl", ["-D", dir, "-l", path(dir, "postgres.log"), "-o", `-F -p ${port} -h 127.0.0.1`, "-w", "start"], { stdio: "ignore" });
  const pool = new Pool({ host: "127.0.0.1", port, database: "postgres", user: "postgres" });
  try {
    for (const f of readdirSync("db").filter(f => /^\d+_.*\.sql$/.test(f) && !f.includes(".down.")).sort()) await pool.query(readFileSync("db/" + f, "utf8"));
    await pool.query(readFileSync("db/030_way_in_board.sql", "utf8")); // Safe to run twice.
    await pool.query("insert into team_partners(id,name,email,role) values('boss','Fictional Owner','owner@example.test','owner'),('jay','Fictional Partner','jay@example.test','partner')");
    const boss = { id: "boss", role: "owner", active: true } as Partner, jay = { id: "jay", role: "partner", active: true } as Partner;
    const tx = async <T>(work: (q: Pool) => Promise<T>) => { const c = await pool.connect(); try { await c.query("begin"); const r = await work(c as unknown as Pool); await c.query("commit"); return r; } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); } };
    const enter = async (name: string, extra: object = {}) => { const email = name.split(" ")[0].toLowerCase() + "@example.test"; const got = (await tx(q => join(q, { name, email, adult: true, terms: true, for: "board", ...extra })))!; return workMember(pool, (await verify(pool, got)).session); };
    const act = (who: Awaited<ReturnType<typeof enter>>, action: string, input: Record<string, unknown> = {}) => tx(q => boardAction(q, who, action, input));

    // Signing up for the board isn't signing up to sell, and the other way round.
    const biz = await enter("Bea Baker"), ann = await enter("Ann Artist"), sam = await enter("Sam Seller", { for: undefined });
    await assert.rejects(createIntro(pool, biz, { id: randomUUID(), job: "personal" }), /selling rules/);
    await agreeIntro(pool, biz, { adult: true, terms: true }); await createIntro(pool, biz, { id: randomUUID(), job: "personal" });
    await assert.rejects(act(sam, "profile", {}), /job board rules/); await assert.rejects(act(sam, "agree", { terms: true }), /18 or older/);
    await act(sam, "agree", { adult: true, terms: true }); assert.equal((await mine(pool, sam)).agreed, true);
    // Joining again under someone else's email never agrees for them.
    const old = await enter("Old Timer", { for: undefined }); await tx(q => join(q, { name: "Old", email: "old@example.test", adult: true, terms: true, for: "board" })); assert.equal((await mine(pool, old)).agreed, false);

    // Posting: pay is required, contact details aren't allowed, Blake opens it.
    const job = { id: randomUUID(), business: "Bea's Bakery", title: "Menu photos", need: "Twenty photos for the new menu.", kind: "one-time", payMin: 40000, payMax: 60000, payUnit: "project", remote: false, place: "Chicago, IL", skills: ["Photography", "Food styling", "photography"], deadline: "2099-01-15" };
    for (const [bad, why] of [[{ payMin: 0 }, /what it pays/], [{ payMax: 100 }, /what it pays/], [{ need: "Text 312-555-0142" }, /Leave phone numbers/], [{ kind: "free" }, /kind of work/], [{ place: "" }, /Place/], [{ deadline: "2020-01-01" }, /deadline/], [{ skills: [] }, /at least one skill/], [{ title: "Send nudes" }, /don't allow/]] as const) await assert.rejects(act(biz, "post", { ...job, id: randomUUID(), ...bad }), why);
    // Blake hears about it once. A retry doesn't post twice or email twice.
    assert.deepEqual((await act(biz, "post", job))!.waiting, { id: job.id, title: "Menu photos", business: "Bea's Bakery", reported: false }); assert.equal((await act(biz, "post", job))!.waiting, undefined);
    assert.equal((await mine(pool, biz)).jobs.length, 1); assert.equal((await mine(pool, biz)).jobs[0].status, "review"); assert.equal((await mine(pool, biz)).jobs[0].deadline, "2099-01-15");
    assert.equal((await browse(pool, ann, {})).jobs.length, 0);
    await assert.rejects(boardDesk(pool, jay), /Only Blake/); await assert.rejects(tx(q => boardDeskAction(q, jay, { action: "job-open", id: job.id })), /Only Blake/);
    assert.equal((await boardDesk(pool, boss)).jobs[0].email, "bea@example.test");
    const live = await tx(q => boardDeskAction(q, boss, { action: "job-open", id: job.id })); assert.equal(live.notices![0].email, "bea@example.test");
    const other = { ...job, id: randomUUID(), title: "Weekend driver", skills: ["Driving"], kind: "part-time", payUnit: "hour", payMin: 2000, payMax: 2500, remote: true, place: "" };
    await act(biz, "post", other); await tx(q => boardDeskAction(q, boss, { action: "job-open", id: other.id }));

    // Finding work: filters, no sign-in needed, best match first.
    const titles = async (f: object, who: typeof ann | null = null) => (await browse(pool, who, f)).jobs.map(j => j.title);
    assert.equal((await titles({})).length, 2); assert.deepEqual(await titles({ text: "MENU P" }), ["Menu photos"]); assert.deepEqual(await titles({ kind: "part-time" }), ["Weekend driver"]);
    assert.deepEqual(await titles({ remote: "no" }), ["Menu photos"]); assert.deepEqual(await titles({ pay: "30000", unit: "project" }), ["Menu photos"]); assert.deepEqual(await titles({ pay: "2200", unit: "hour" }), ["Weekend driver"]); assert.deepEqual(await titles({ text: "%" }), []);
    await assert.rejects(act(ann, "profile", { headline: "Food photographer", skills: ["Photography"], links: ["http://x.example"] }), /https/);
    await assert.rejects(act(ann, "profile", { headline: "Email ann@mail.example", skills: ["Photography"] }), /Leave phone numbers/);
    await act(ann, "profile", { headline: "Food photographer", about: "I shoot menus.", skills: ["Photography", "Lightroom"], links: ["https://ann.example/work"], availability: "Weekends", place: "Chicago", remote: true, visible: false });
    const seen = (await browse(pool, ann, {})).jobs; assert.equal(seen[0].title, "Menu photos"); assert.deepEqual(seen[0].matched, ["Photography"]);
    assert.doesNotMatch(JSON.stringify(seen), /example\.test|Bea Baker/);

    // Matching the other way: only people who chose to be found, first name only.
    assert.equal((await people(pool, biz, job.id)).people.length, 0);
    await act(ann, "profile", { headline: "Food photographer", skills: ["Photography"], links: [], remote: true, place: "Chicago", visible: true });
    const found = (await people(pool, biz, job.id)).people; assert.equal(found[0].name, "Ann"); assert.doesNotMatch(JSON.stringify(found), /Artist|example\.test/);
    await assert.rejects(people(pool, ann, job.id), /not found/);
    const invited = await act(biz, "invite", { job: job.id, person: ann.id }); assert.equal(invited!.notices![0].email, "ann@example.test"); assert.equal((await act(biz, "invite", { job: job.id, person: ann.id }))!.notices!.length, 0);
    assert.equal((await mine(pool, ann)).applications[0].status, "invited");

    // Applying sends the resume without a phone or email, even one hidden in the text.
    const resume = { headline: "Photographer", summary: "Reach me at ann@mail.example or 312-555-0142.", skills: ["Photography"], experience: [{ title: "Photographer", employer: "Cafe", dates: "2020-2024", bullets: ["Shot 200 menus"] }], contact: { email: "ann@mail.example" } };
    await assert.rejects(act(biz, "apply", { job: job.id, resume }), /your own job/); await assert.rejects(act(ann, "apply", { job: job.id }), /resume/); await assert.rejects(act(ann, "apply", { job: job.id, resume: { summary: " " } }), /empty/);
    const applied = await act(ann, "apply", { job: job.id, note: "I'd love this one.", resume }), id = (applied!.reply as { id: string }).id;
    assert.equal(applied!.notices![0].email, "bea@example.test"); await assert.rejects(act(ann, "apply", { job: job.id, resume }), /already applied/);
    const got = (await mine(pool, biz)).applications[0]; assert.equal(got.with, "Ann"); assert.equal(got.mine, false); assert.equal(got.resume.summary, "Reach me at [hidden] or [hidden]."); assert.equal(got.resume.experience[0].dates, "2020-2024"); assert.equal(got.contact, null);
    assert.doesNotMatch(JSON.stringify(got), /mail\.example|0142/);

    // Messages: private to the two of them, no contact details until both agree.
    const say = (who: typeof ann, body: string) => act(who, "message", { id: randomUUID(), application: id, body });
    assert.equal((await say(biz, "Hi Ann, are you free Sunday?"))!.notices!.length, 1); assert.equal((await say(biz, "Morning is best."))!.notices!.length, 0); // One email, not one per message.
    assert.equal((await mine(pool, ann)).unread, 2); assert.equal((await mine(pool, ann)).applications[0].status, "talking");
    assert.deepEqual((await thread(pool, ann, id)).messages.map(m => m.mine), [false, false]); assert.equal((await mine(pool, ann)).unread, 0);
    await assert.rejects(say(ann, "Text me 312 555 0142"), /stay hidden/); await assert.rejects(say(ann, "kys"), /don't allow/); await assert.rejects(say(sam, "Hello"), /Not found/); await assert.rejects(thread(pool, sam, id), /Not found/);
    await act(ann, "share", { application: id, on: true }); assert.equal((await thread(pool, biz, id)).application.contact, null); assert.equal((await thread(pool, biz, id)).application.theyShare, true);
    await act(biz, "share", { application: id, on: true }); assert.equal((await thread(pool, biz, id)).application.contact, "ann@example.test"); assert.equal((await thread(pool, biz, id)).application.with, "Ann Artist"); assert.equal((await thread(pool, ann, id)).application.contact, "bea@example.test");
    await say(ann, "Call 312-555-0142");
    await assert.rejects(act(ann, "status", { application: id, status: "hired" }), /can't do that/); await act(biz, "status", { application: id, status: "hired" }); assert.equal((await mine(pool, ann)).applications[0].status, "hired");

    // Report shows Blake that conversation and nothing else. Block hides both ways.
    assert.equal((await boardDesk(pool, boss)).reports.length, 0); await assert.rejects(act(ann, "report", { application: id, reason: "meh" }), /Pick a reason/);
    await act(ann, "report", { application: id, reason: "Asks for money", note: "Wanted a deposit" }); await act(ann, "report", { application: id, reason: "Asks for money" });
    const desk = await boardDesk(pool, boss); assert.equal(desk.reports.length, 1); assert.equal(desk.reports[0].about, "Bea Baker"); assert.equal(desk.reports[0].messages.length, 3);
    await tx(q => boardDeskAction(q, boss, { action: "report-done", id: desk.reports[0].id })); assert.equal((await boardDesk(pool, boss)).reports.length, 0);
    await act(ann, "block", { application: id }); assert.equal((await browse(pool, ann, {})).jobs.length, 0); assert.equal((await mine(pool, biz)).applications.length, 0); await assert.rejects(say(biz, "Hello?"), /Not found/); assert.equal((await people(pool, biz, other.id)).people.length, 0);
    // Three people reporting a job hides it until Blake looks. One person can't do it alone.
    for (const n of ["One A", "Two B", "Three C"]) { const p = await enter(n); const first = (await act(p, "report", { job: other.id, reason: "Scam or fake" }))!; assert.equal(first.waiting?.reported, n === "Three C" ? true : undefined); assert.equal((await act(p, "report", { job: other.id, reason: "Scam or fake" }))!.waiting, undefined); assert.equal((await titles({})).includes("Weekend driver"), n !== "Three C"); }
    await tx(q => boardDeskAction(q, boss, { action: "job-open", id: other.id })); assert.equal((await titles({})).length, 2);

    // Withdrawing, closing, pausing, old jobs.
    const late = (await act(sam, "apply", { job: other.id, resume }))!.reply as { id: string }; await act(sam, "status", { application: late.id, status: "withdrawn" }); assert.equal((await mine(pool, biz)).applications.length, 0);
    await act(biz, "close", { id: job.id }); await assert.rejects(act(biz, "close", { id: job.id }), /already closed/); await assert.rejects(act(sam, "apply", { job: job.id, resume }), /closed/);
    await assert.rejects(act({ ...biz, status: "paused" }, "post", { ...job, id: randomUUID() }), /paused/); await pool.query("update earn_members set status='paused' where id=$1", [biz.id]); assert.equal((await titles({})).length, 0); await pool.query("update earn_members set status='active' where id=$1", [biz.id]);
    await pool.query("update board_jobs set opened_at=now()-interval '46 days' where id=$1", [other.id]); assert.equal((await titles({})).length, 0);
    assert.equal(await boardAction(pool, sam, "nope", {}), null);

    // Deleting an account removes everything they posted, sent or said.
    await closeMember(pool, ann); await closeMember(pool, biz);
    for (const [table, column] of [["board_profiles", "member_id"], ["board_jobs", "member_id"], ["board_applications", "member_id"], ["board_messages", "sender_id"], ["board_blocks", "member_id"], ["board_members", "member_id"]]) assert.equal((await pool.query(`select count(*)::int n from ${table} where ${column}=any($1)`, [[ann.id, biz.id]])).rows[0].n, 0, table);
    await pool.query(readFileSync("db/030_way_in_board.down.sql", "utf8"));
  } finally {
    await pool.end(); execFileSync("pg_ctl", ["-D", dir, "-m", "fast", "-w", "stop"], { stdio: "ignore" });
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
