import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import { Pool } from "pg";
import { confirmedEvidence } from "./auditor-fixtures";
import { PRACTICE } from "../lib/earn/rules";
import type { Partner } from "../lib/team/types";
import { DAILY_LEADS, HAND, importLeadFile, leadCounts, markLead, myLeads, practice, takeLead } from "../lib/work/leads";
import { answerIntro, closeMember, createIntro, join, verify, workDesk, workMember } from "../lib/work/store";

const hasPostgres = (() => { try { execFileSync("initdb", ["--version"], { stdio: "ignore" }); return true; } catch { return false; } })();
const found = (n: number, more: object = {}) => {
  const at = new Date().toISOString(), site = `https://shop${n}.example/`, phone = `31255501${String(n).padStart(2, "0")}`;
  return { business: `FICTIONAL Shop ${n}`, contact: "", phone, email: "", website: site, channel: "Online", notes: "Draft only", created_at: at, vertical: "salon", city: "Austin", state: "TX", time_zone: "America/Chicago", metro: "austin,TX",
    draft_email: "Fictional draft", reply_to: "blake@koinophobialabs.com", evidence: [{ ...confirmedEvidence(), measured_at: at }], contact_route: { kind: "phone", value: phone, name: "", source_url: site, measured_at: at }, fit_score: 50 - n, score_reason: "Fictional.",
    suggested_offer: { id: "fix", name: "The Fix", price: 29900, cadence: "once" }, opener: "Fictional.", source_url: "https://www.openstreetmap.org/node/1", discovered_at: at, ...more };
};
test("leads go from the generator's file to one seller at a time, on real PostgreSQL", { skip: !hasPostgres }, async () => {
  const dir = mkdtempSync(path(tmpdir(), "way-in-leads-pg-"));
  const net = createServer(); await new Promise<void>(r => net.listen(0, "127.0.0.1", r));
  const port = (net.address() as { port: number }).port; await new Promise<void>(r => net.close(() => r()));
  execFileSync("initdb", ["-D", dir, "-A", "trust", "-U", "postgres", "--no-locale", "-E", "UTF8"], { stdio: "ignore" });
  execFileSync("pg_ctl", ["-D", dir, "-l", path(dir, "postgres.log"), "-o", `-F -p ${port} -h 127.0.0.1`, "-w", "start"], { stdio: "ignore" });
  const db = new Pool({ host: "127.0.0.1", port, database: "postgres", user: "postgres" });
  try {
    const run = (f: string) => db.query(readFileSync("db/" + f, "utf8"));
    for (const f of readdirSync("db").filter(f => /^\d+_.*\.sql$/.test(f) && !f.includes(".down.")).sort()) await run(f);
    // Our four files can be undone and put back without touching anything else.
    const names = async () => (await db.query("select table_name from information_schema.tables where table_schema='public' order by 1")).rows.map(r => r.table_name as string);
    const before = await names();
    for (const f of ["031_way_in_leads", "030_way_in_board", "027_way_in_work", "026_way_in_earn"]) await run(f + ".down.sql");
    const without = await names(); assert.ok(!without.some(n => /^(earn|board)_/.test(n))); assert.deepEqual(before.filter(n => !without.includes(n)).filter(n => !/^(earn|board)_/.test(n)), []);
    for (const f of ["026_way_in_earn", "027_way_in_work", "030_way_in_board", "031_way_in_leads", "031_way_in_leads"]) await run(f + ".sql");
    assert.deepEqual(await names(), before);

    await db.query("insert into team_partners(id,name,email,role) values('boss','Fictional Owner','owner@example.test','owner'),('jay','Fictional Partner','jay@example.test','partner')");
    const boss = { id: "boss", role: "owner", active: true } as Partner, jay = { id: "jay", role: "partner", active: true } as Partner;
    await db.query("insert into team_leads(id,partner_id,business,phone,website,data) values('j1','jay','Jay Shop','(312) 555-0102','https://other.example','{}')");
    await db.query("insert into team_opt_outs(key,recorded_by) values('host:shop3.example','boss')");

    // The file: Jayvon's lead, someone who said no, a repeat and one with no phone are all skipped.
    await assert.rejects(importLeadFile(db, jay, [found(1)]), /Only Blake/);
    await assert.rejects(importLeadFile(db, boss, [{ ...found(1), evidence: [] }]), /evidence/);
    assert.deepEqual(await importLeadFile(db, boss, [found(1), found(2), found(3), found(1), found(4, { phone: "", contact_route: { kind: "form", value: "https://shop4.example/contact", name: "", source_url: "https://shop4.example/", measured_at: new Date().toISOString() } })]), { ok: true, added: 1, skipped: 4 });
    assert.deepEqual(await importLeadFile(db, boss, [found(1)]), { ok: true, added: 0, skipped: 1 });

    const person = async (n: string, email: string) => { const c = (await join(db, { name: n, email, adult: true, terms: true }))!; return workMember(db, (await verify(db, c)).session); };
    const sam = await person("Sam Sample", "sam@example.test"), ann = await person("Ann Example", "ann@example.test");
    let mine = await myLeads(db, sam); assert.equal(mine.trained, false); assert.equal(mine.practice.length, PRACTICE.length); assert.ok(!JSON.stringify(mine.practice).includes("right"));
    await assert.rejects(takeLead(db, sam), /practice/); await assert.rejects(practice(db, sam, { answers: [0] }), /Not quite/);
    for (const m of [sam, ann]) await practice(db, m, { answers: PRACTICE.map(p => p.right) });

    // One lead, two people: only one gets it.
    const race = await Promise.allSettled([sam, ann].map(async m => { const c = await db.connect(); try { await c.query("begin"); await takeLead(c, m); await c.query("commit"); } catch (e) { await c.query("rollback"); throw e; } finally { c.release(); } }));
    assert.equal(race.filter(r => r.status === "fulfilled").length, 1);
    const [a, b] = race[0].status === "fulfilled" ? [sam, ann] : [ann, sam];
    mine = await myLeads(db, a); const l = mine.leads[0]; assert.equal(mine.leads.length, 1); assert.equal((await myLeads(db, b)).leads.length, 0);
    assert.equal(l.business, "FICTIONAL Shop 1"); assert.equal(l.price, 29900); assert.match(l.opener, /This is a sales call/); assert.match(l.message, /I get paid if you hire us/); assert.ok(l.problem && l.see); assert.match(l.check, /Open the page on your phone/);
    await assert.rejects(markLead(db, b, { id: l.id, status: "interested" }), /isn't yours/);

    // No link until they say yes. Then the sale works like any other, and Blake still doesn't "already know" them.
    const link = { id: randomUUID(), job: "website-fix", lead: l.id };
    await assert.rejects(createIntro(db, a, link), /said yes first/);
    await markLead(db, a, { id: l.id, status: "no_answer" }); mine = await myLeads(db, a); assert.equal(mine.leads[0].calls, 1); assert.equal(mine.leads[0].wait, "today"); assert.equal(mine.leads[0].callNow, false);
    await markLead(db, a, { id: l.id, status: "interested" });
    await assert.rejects(createIntro(db, b, { ...link, id: randomUUID() }), /said yes first/); await assert.rejects(createIntro(db, a, { ...link, job: "app-build" }), /from the list/);
    const made = await createIntro(db, a, link); assert.deepEqual(await createIntro(db, a, link), made);
    await assert.rejects(createIntro(db, a, { ...link, id: randomUUID() }), /already have a link/);
    assert.equal((await myLeads(db, a)).leads[0].intro, link.id);
    await answerIntro(db, made.link.split("/").pop()!, { name: "Casey Owner", email: "casey@shop1.example", phone: l.phone, website: l.website, need: "Fix it", contact: true });
    const desk = await workDesk(db, boss); assert.equal(desk.intros[0].known, false); assert.equal(desk.leads!.interested, 1); assert.equal((await workDesk(db, jay)).leads, null);

    // A week untouched and it moves to someone else, never back to the same person.
    assert.equal((await importLeadFile(db, boss, [found(5)])).added, 1);
    await takeLead(db, a); await assert.rejects(takeLead(db, b), /No leads/);
    await db.query("update earn_leads set worked_at=now()-interval '8 days' where website='https://shop5.example/'");
    assert.equal((await myLeads(db, a)).leads.length, 1); await assert.rejects(takeLead(db, a), /No leads/);
    await takeLead(db, b); const five = (await myLeads(db, b)).leads[0]; assert.equal(five.business, "FICTIONAL Shop 5");
    // Three tries is enough. "Don't contact me" sticks for the whole studio.
    for (let k = 0; k < 3; k++) await markLead(db, b, { id: five.id, status: "no_answer" });
    assert.equal((await myLeads(db, b)).leads.length, 0); await assert.rejects(markLead(db, b, { id: five.id, status: "interested" }), /isn't yours/);
    await importLeadFile(db, boss, [found(6)]); await takeLead(db, b); await markLead(db, b, { id: (await myLeads(db, b)).leads[0].id, status: "do_not_contact" });
    assert.ok((await db.query("select 1 from team_opt_outs where key='host:shop6.example'")).rows[0]);

    // Limits: five in hand, ten a day. A lead who said no after the file came in is dropped, and an old one isn't used.
    await importLeadFile(db, boss, Array.from({ length: 20 }, (_, k) => found(10 + k)));
    await db.query("insert into team_opt_outs(key,recorded_by) values('host:shop10.example','boss')"); await db.query("update earn_leads set found_at=now()-interval '60 days' where website='https://shop11.example/'");
    for (let k = 0; k < HAND; k++) await takeLead(db, a);
    const hand = (await myLeads(db, a)).leads.filter(x => x.status === "new"); assert.equal(hand.length, HAND); assert.ok(!hand.some(x => /Shop 1[01]$/.test(x.business)));
    await assert.rejects(takeLead(db, a), /Finish one first/);
    for (const x of hand) await markLead(db, a, { id: x.id, status: "not_interested" });
    let more = 0; try { for (;;) { await takeLead(db, a); more++; await markLead(db, a, { id: (await myLeads(db, a)).leads.find(x => x.status === "new")!.id, status: "fixed" }); } } catch (e) { assert.match(String(e), /for today/); }
    assert.equal(more, DAILY_LEADS - HAND - 2);

    // Leaving gives leads back.
    await takeLead(db, b); const open = (await leadCounts(db)).open; await closeMember(db, b); assert.equal((await leadCounts(db)).open, open + 1);
  } finally {
    await db.end(); execFileSync("pg_ctl", ["-D", dir, "-m", "immediate", "stop"], { stdio: "ignore" }); rmSync(dir, { recursive: true, force: true });
  }
});
