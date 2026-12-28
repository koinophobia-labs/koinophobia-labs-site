"use client";
import { useState } from "react";
import { money } from "@/lib/team/config";
import { STATUS_LABEL } from "@/lib/work/catalog";
import type { BoardDesk } from "@/lib/work/board";
import type { DeskIntro, WorkDesk } from "@/lib/work/store";

type Act = (action: string, body: object) => Promise<{ link?: string; added?: number; skipped?: number } | undefined>;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" });
const offerName: Record<string, string> = { fix: "The Fix · $299", tune: "Site Tune-Up · $750" };

export function WayInDesk({ desk, board, act, copy, disabled }: { desk: WorkDesk; board?: BoardDesk; act: Act; copy: (v: string) => void; disabled: boolean }) {
  const { owner, intros } = desk, open = intros.filter(i => !["paid", "closed", "refunded"].includes(i.status));
  const [added, setAdded] = useState("");
  const owed = desk.people.reduce((n, p) => n + Math.max(0, p.earned - p.paid), 0);
  return <>
    {board && <Board board={board} act={act} disabled={disabled} />}
    <div className="team-stats">
      <section className="team-stat"><p>Waiting on {owner ? "you" : "your call"}</p><strong>{intros.filter(i => i.status === "yes").length}</strong><small>Said yes, not contacted yet</small></section>
      <section className="team-stat"><p>Open</p><strong>{open.length}</strong><small>Everyone still in motion</small></section>
      <section className="team-stat"><p>{owner ? "Owed to Way In people" : "Paid"}</p><strong>{owner ? money(owed) : intros.filter(i => i.status === "paid").length}</strong><small>{owner ? "From cleared payments" : "Your closed sales"}</small></section>
    </div>
    <div className="team-section-title"><h2>Sales <span>{intros.length}</span></h2></div>
    {!intros.length && <section className="team-card"><p>{owner ? "Nobody yet. They land here the moment someone fills in their link." : "Nobody yet. Website work Blake gives you lands here."}</p></section>}
    <div className="way-in-list">{intros.map(i => <Intro key={i.id} i={i} desk={desk} act={act} copy={copy} disabled={disabled} />)}</div>
    {desk.leads && <>
      <div className="team-section-title"><h2>Leads to call <span>{desk.leads.open} ready</span></h2></div>
      <section className="team-card"><p>{desk.leads.working} being called · {desk.leads.interested} said yes · {desk.leads.done} finished</p>
        <p className="team-fine">For people who don&apos;t know anyone to sell to. Add a leads.json file from the lead generator. Jayvon&apos;s leads and anyone who said no are skipped.</p>
        <label>Add a file <input type="file" accept="application/json,.json" disabled={disabled} onChange={async e => { const box = e.target, file = box.files?.[0]; if (!file) return;
          try { const r = await act("way-in", { action: "leads", leads: JSON.parse(await file.text()) }); if (r) setAdded(`Added ${r.added}. Skipped ${r.skipped}.`); } catch { setAdded("That file couldn't be read."); } box.value = ""; }} /></label>
        {added && <p role="status">{added}</p>}</section>
    </>}
    {owner && <>
      <div className="team-section-title"><h2>What people can sell</h2></div>
      <section className="team-card way-in-jobs">{desk.jobs.map(j => <div key={j.id}><span>{j.title}</span>
        <button className="team-button secondary" disabled={disabled} aria-pressed={j.full} onClick={() => act("way-in", { action: "full", id: j.id, full: !j.full })}>{j.full ? "Full. Open it again" : "Open. Mark full"}</button></div>)}</section>
      <div className="team-section-title"><h2>Way In people <span>{desk.people.length}</span></h2></div>
      {!desk.people.length && <section className="team-card"><p>Nobody has joined yet.</p></section>}
      <div className="way-in-list">{desk.people.map(p => <Person key={p.id} p={p} act={act} disabled={disabled} />)}</div>
    </>}
  </>;
}
const pay = (j: BoardDesk["jobs"][number]) => `${money(j.payMin)}${j.payMax > j.payMin ? ` to ${money(j.payMax)}` : ""} ${j.payUnit === "hour" ? "an" : "a"} ${j.payUnit}`;
function Board({ board, act, disabled }: { board: BoardDesk; act: Act; disabled: boolean }) {
  const waiting = board.jobs.filter(j => j.status === "review"), live = board.jobs.filter(j => j.status === "open"), c = board.counts;
  const go = (action: string, id: string) => act("way-in", { action, id });
  const remove = (j: BoardDesk["jobs"][number]) => { if (confirm(`Take down "${j.title}"? ${j.business} gets an email.`)) void go("job-remove", j.id); };
  return <>
    <div className="team-section-title"><h2>Job board <span>{waiting.length + board.reports.length} to check</span></h2></div>
    <p className="team-fine">{c.open} open jobs · {c.people} profiles · {c.applications} applications · {c.hired} hired</p>
    {!waiting.length && !board.reports.length && <section className="team-card"><p>Nothing to check. New jobs wait here until you open them.</p></section>}
    <div className="way-in-list">
      {board.reports.map(r => <section className="team-card way-in-intro" key={r.id}><div className="team-card-kicker">REPORT<span className="team-tag">{r.reason}</span></div><h2>{r.about}</h2>
        <p>Reported by {r.from}{r.job && ` about "${r.job}"`}.</p>{r.note && <p>{r.note}</p>}
        {r.messages.length > 0 && <details><summary>Their messages ({r.messages.length})</summary>{r.messages.map((m, n) => <p key={n}><strong>{m.by}:</strong> {m.body}</p>)}</details>}
        <div className="team-actions"><button className="team-button secondary" disabled={disabled} onClick={() => { if (confirm(`Pause ${r.about}? They can't post, apply or message, and their jobs are hidden.`)) void act("earners", { id: r.aboutId, action: "pause" }); }}>Pause them</button><button className="text-button" disabled={disabled} onClick={() => go("report-done", r.id)}>Done with this</button></div></section>)}
      {waiting.map(j => <section className="team-card way-in-intro" key={j.id}><div className="team-card-kicker">{j.reports ? `HIDDEN AFTER ${j.reports} REPORTS` : "NEW JOB"}<span className="team-tag">{j.kind}</span></div><h2>{j.title}</h2><p>{j.need}</p>
        <dl><dt>Business</dt><dd>{j.business}</dd><dt>Pays</dt><dd>{pay(j)}</dd><dt>Where</dt><dd>{[j.remote && "Remote", j.place].filter(Boolean).join(", ")}</dd><dt>Skills</dt><dd>{j.skills.join(", ")}</dd><dt>Posted by</dt><dd>{j.by} · <a href={`mailto:${j.email}`}>{j.email}</a></dd></dl>
        <div className="team-actions"><button className="team-button" disabled={disabled} onClick={() => go("job-open", j.id)}>Open it</button><button className="team-button secondary" disabled={disabled} onClick={() => remove(j)}>Don&apos;t allow</button></div></section>)}
    </div>
    {live.length > 0 && <section className="team-card way-in-jobs">{live.map(j => <div key={j.id}><span>{j.title} · {j.business} · {pay(j)}</span><button className="team-button secondary" disabled={disabled} onClick={() => remove(j)}>Take down</button></div>)}</section>}
  </>;
}
function Intro({ i, desk, act, copy, disabled }: { i: DeskIntro; desk: WorkDesk; act: Act; copy: (v: string) => void; disabled: boolean }) {
  const [to, setTo] = useState(desk.partners[0]?.id ?? ""), way = (body: object) => act("way-in", { id: i.id, ...body });
  const done = i.status === "paid" || i.status === "refunded";
  return <section className="team-card way-in-intro">
    <div className="team-card-kicker">{i.title.toUpperCase()}<span className={"team-tag" + (i.status === "paid" ? " green" : "")}>{STATUS_LABEL[i.status]}</span></div>
    <h2>{i.name}</h2><p>{i.need}</p>
    <dl><dt>Email</dt><dd><a href={`mailto:${i.email}`}>{i.email}</a></dd>{i.phone && <><dt>Phone</dt><dd><a href={`tel:${i.phone.replace(/[^\d+]/g, "")}`}>{i.phone}</a></dd></>}
      {i.website && <><dt>Website</dt><dd><a href={i.website} target="_blank" rel="noopener noreferrer">{i.website.replace(/^https?:\/\//, "")}</a></dd></>}<dt>When</dt><dd>{i.timing}</dd>
      <dt>From</dt><dd>{i.from}{i.saidYesAt && `, ${day(i.saidYesAt)}`}</dd>{i.partner && desk.owner && <><dt>With</dt><dd>{i.partner}</dd></>}</dl>
    {i.paid > 0 && <p><strong>{money(i.paid)}</strong> paid{desk.owner && !i.known && !i.teamClosed && <> · {money(i.owed)} to {i.from}</>}</p>}
    {i.known && <p className="team-fine">You already knew this person, so no commission is owed.</p>}
    {i.teamClosed && <p className="team-fine">{i.partner ? `${i.partner} is closing this one` : "You closed this one"}, so {i.from} isn&apos;t paid for it.</p>}
    {i.quotes.map((q, n) => <p key={n}>{offerName[q.offer] ?? q.offer}{q.link && <> · <button className="text-button" onClick={() => copy(q.link!)}>Copy payment link</button></>}</p>)}
    {i.suggestions.map(s => <p key={s.id}>{i.name} paid {money(s.amount)} on {day(s.at)}, outside their link. <button className="text-button" disabled={disabled} onClick={() => { if (confirm(`Count this ${money(s.amount)} for ${i.from}'s sale?`)) void way({ action: "link-payment", payment: s.id }); }}>Count it</button></p>)}
    <div className="team-actions">
      {!done && <label>Status<select value={i.status} disabled={disabled} onChange={e => way({ action: "status", status: e.target.value })}>{(["yes", "talking", "quoted", "closed"] as const).map(s => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></label>}
      {i.partner && !done && i.status !== "closed" && ["fix", "tune"].filter(o => !i.quotes.some(q => q.offer === o)).map(o => <button key={o} className="team-button secondary" disabled={disabled} onClick={async () => { const r = await way({ action: "quote", offer: o }); if (r?.link) copy(r.link); }}>Quote {offerName[o]}</button>)}
      {i.canGive && desk.partners.length > 0 && <>{desk.partners.length > 1 && <label>Partner<select value={to} onChange={e => setTo(e.target.value)}>{desk.partners.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
        <button className="team-button" disabled={disabled} onClick={() => { const n = desk.partners.find(p => p.id === to)?.name.split(" ")[0]; if (confirm(`Give this to ${n}? ${n} closes it and gets 40%. ${i.from} gets nothing for it.`)) void way({ action: "give", partner: to }); }}>Give to {desk.partners.find(p => p.id === to)?.name.split(" ")[0]}</button></>}
      {i.crmLead && <a className="text-button" href={`/crm/leads/${i.crmLead}`}>Client record</a>}
      {desk.owner && !done && !i.partner && <button className="text-button" disabled={disabled} onClick={() => way({ action: "team-closed", closed: !i.teamClosed })}>{i.teamClosed ? `${i.from} closed it` : "I had to sell it myself"}</button>}
      {desk.owner && !done && <button className="text-button" disabled={disabled} onClick={() => way({ action: "known", known: !i.known })}>{i.known ? "Count it after all" : "I already knew them"}</button>}
    </div>
  </section>;
}
function Person({ p, act, disabled }: { p: WorkDesk["people"][number]; act: Act; disabled: boolean }) {
  const owed = p.earned - p.paid, first = p.name.split(" ")[0];
  return <section className="team-card way-in-intro"><div className="team-card-kicker">{p.referred ? "FROM MESSIAH" : "JOINED IN THE APP"}<span className="team-tag">{p.status}</span></div><h2>{p.name}</h2>
    <p><a href={`mailto:${p.email}`}>{p.email}</a></p><p>{p.sent} sent · {p.yes} said yes · earned {money(p.earned)} · {owed < 0 ? `${money(-owed)} to take back` : `${money(owed)} owed`}</p>
    <div className="team-actions">
      {owed > 0 && <button className="team-button" disabled={disabled} onClick={() => { if (confirm(`Record that you already paid ${p.name} ${money(owed)}? This doesn't send money.`)) void act("earners", { id: p.id, action: "payout", cents: owed }); }}>Record {money(owed)} paid</button>}
      {p.status === "active" && <button className="team-button secondary" disabled={disabled} onClick={() => act("earners", { id: p.id, action: "pause" })}>Pause {first}</button>}
      {p.status === "paused" && <button className="team-button secondary" disabled={disabled} onClick={() => act("way-in", { action: "resume", id: p.id })}>Turn {first} back on</button>}
    </div></section>;
}
