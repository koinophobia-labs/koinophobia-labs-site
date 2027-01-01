"use client";
import { useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { OFFERS, PRACTICE, STATUS, ZONES, canCallNow, emailMessage, payLink, resumeLine, textMessage, usd, type Business, type DeskData, type EarnOffer } from "@/lib/earn/rules";
import { post, problem } from "../post";

const minute = (f: () => void) => { const t = setInterval(f, 30000); return () => clearInterval(t); };
const useNow = () => useSyncExternalStore(minute, () => Math.floor(Date.now() / 60000), () => 0);
const shown = (p: string) => p ? `(${p.slice(0, 3)}) ${p.slice(3, 6)}-${p.slice(6)}` : "";
type Send = (action: string, body: unknown) => Promise<boolean>;

function Copy({ text, label }: { text: string; label: string }) {
  const [done, set] = useState("");
  return <button type="button" className="earn-button earn-quiet" onClick={async () => { try { await navigator.clipboard.writeText(text); set("Copied"); } catch { set("Couldn't copy"); } setTimeout(() => set(""), 2000); }}><span aria-live="polite">{done || label}</span></button>;
}
function Practice({ send, busy }: { send: Send; busy: boolean }) {
  const [picked, pick] = useState<number[]>([]);
  return <section className="earn-card"><p className="eyebrow">First</p><h2>Practice call</h2><p>Six moments from a real kind of call. Get them right and your desk opens.</p>
    {PRACTICE.map((p, i) => <fieldset key={p.q}><legend>{i + 1}. {p.q}</legend>{p.a.map((a, j) => <label className="earn-check" key={a}><input type="radio" name={`q${i}`} checked={picked[i] === j} onChange={() => pick(x => { const n = [...x]; n[i] = j; return n; })} /><span>{a}</span></label>)}</fieldset>)}
    <button className="earn-button" disabled={busy || PRACTICE.some((_, i) => picked[i] === undefined)} onClick={() => send("practice", { answers: picked })}>Check my answers</button></section>;
}
function Card({ b, data, send, busy, now }: { b: Business; data: DeskData; send: Send; busy: boolean; now: number }) {
  const [asking, ask] = useState(false), [ok, setOk] = useState({ mayText: b.mayText, mayEmail: b.mayEmail });
  const closed = b.status === "sold" || b.status === "do_not_contact", open = now > 0 && canCallNow(b.zone, new Date(now * 60000));
  const first = data.name.split(" ")[0], mail = emailMessage(data.name, data.code, b, data.mailingAddress);
  const go = (status: string, more = {}) => send("update", { id: b.id, status, ...more });
  return <article className={`earn-card earn-biz${closed ? " is-closed" : ""}`}><header><h3>{b.name}</h3><span className={`earn-tag is-${b.status}`}>{STATUS[b.status]}</span></header>
    <p>{b.problem}</p><p className="earn-note"><a href={b.website} target="_blank" rel="noopener noreferrer">{b.website.replace(/^https?:\/\//, "")}</a>{b.phone && ` · ${shown(b.phone)}`} · {ZONES[b.zone]}</p>
    {!closed && !data.paused && <><div className="earn-row">
      {b.phone && (open ? <a className="earn-button" href={`tel:+1${b.phone}`}>Call</a> : <span className="earn-note">Call between 8 AM and 9 PM {ZONES[b.zone]} time.</span>)}
      {b.mayText && open && <a className="earn-button earn-quiet" href={`sms:+1${b.phone}?&body=${encodeURIComponent(textMessage(first, data.code, b))}`}>Text the link</a>}
      {b.mayEmail && data.mailingAddress && <a className="earn-button earn-quiet" href={`mailto:${b.email}?subject=${encodeURIComponent(mail.subject)}&body=${encodeURIComponent(mail.body)}`}>Email the link</a>}</div>
    <div className="earn-row" role="group" aria-label={`What happened with ${b.name}`}><button className="earn-link" disabled={busy} onClick={() => go("no_answer")}>No answer</button><button className="earn-link" aria-expanded={asking} onClick={() => ask(!asking)}>Interested</button><button className="earn-link" disabled={busy} onClick={() => go("not_interested")}>Not interested</button></div>
    {asking && <div className="earn-ask"><p>What did they say yes to?</p>{b.phone && <label className="earn-check"><input type="checkbox" checked={ok.mayText} onChange={e => setOk({ ...ok, mayText: e.target.checked })} /><span>A text to {shown(b.phone)}</span></label>}{b.email && <label className="earn-check"><input type="checkbox" checked={ok.mayEmail} onChange={e => setOk({ ...ok, mayEmail: e.target.checked })} /><span>An email to {b.email}</span></label>}<button className="earn-button" disabled={busy} onClick={async () => { if (await go("interested", ok)) ask(false); }}>Save</button></div>}</>}
    {!closed && <button className="earn-link earn-stop" disabled={busy} onClick={() => { if (window.confirm(`Never contact ${b.name} again? This can't be undone.`)) void go("do_not_contact"); }}>Do not contact</button>}
  </article>;
}
export function Desk({ data }: { data: DeskData }) {
  const router = useRouter(), now = useNow(), [busy, setBusy] = useState(false), [error, setError] = useState(""), [adding, setAdding] = useState(false);
  const send: Send = async (action, body) => {
    if (data.demo) { setError("This is a preview with made-up data. Nothing is saved."); return false; }
    setBusy(true); setError("");
    try { await post(`/way-in/earn/api/${action}`, body); router.refresh(); return true; } catch (e) { setError(problem(e)); return false; } finally { setBusy(false); }
  };
  const line = resumeLine(data.sales);
  return <div className="earn-desk">
    {data.demo && <p className="earn-banner">Preview. Every name, number and sale here is made up.</p>}
    {data.paused && <p className="earn-banner">Selling is paused on your account. Your earnings are safe.</p>}
    <h1>{data.trained ? "Your desk" : `Welcome, ${data.name.split(" ")[0]}`}</h1>
    {error && <p className="earn-error" role="alert">{error}</p>}
    {!data.trained ? <Practice send={send} busy={busy} /> : <>
      <dl className="earn-money"><div><dt>Earned</dt><dd>{usd(data.earned)}</dd></div><div><dt>Paid to you</dt><dd>{usd(data.paid)}</dd></div><div><dt>{data.owedBack ? "Taken from your next pay" : "Coming to you"}</dt><dd>{usd(data.owedBack || data.owed)}</dd></div></dl>
      <div className="earn-cols"><section><div className="earn-head"><h2>Businesses</h2>{!data.paused && <button className="earn-button" aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? "Close" : "Add one"}</button>}</div>
        {adding && <form className="earn-form earn-card" onSubmit={async e => { e.preventDefault(); const form = e.currentTarget; if (await send("add", Object.fromEntries(new FormData(form)))) { form.reset(); setAdding(false); } }}>
          <label>Business name<input name="name" maxLength={160} required /></label><label>Website<input name="website" inputMode="url" maxLength={500} required /></label>
          <label>What&apos;s broken? Only what you saw yourself.<input name="problem" maxLength={240} placeholder="The booking button opens an error page" required /></label>
          <label>Business phone<input name="phone" type="tel" maxLength={40} /></label><label>Business email<input name="email" type="email" maxLength={254} /></label>
          <label>Their time zone<select name="zone" defaultValue="" required><option value="" disabled>Pick one</option>{Object.entries(ZONES).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
          <button className="earn-button" disabled={busy}>Add business</button></form>}
        {!data.businesses.length && !adding && <p className="earn-card">Nobody here yet. Find one business with something really broken.</p>}
        {data.businesses.map(b => <Card key={b.id} b={b} data={data} send={send} busy={busy} now={now} />)}</section>
      <aside><section className="earn-card"><h2>What to say</h2><ol className="earn-script"><li>Hi, is this the owner? I&apos;m {data.name.split(" ")[0]}, I help businesses fix their websites, through Way In. This is a cold call, about one thing on yours.</li><li>Say what&apos;s broken. Ask them to open it while you&apos;re on the phone.</li><li>We can fix that one thing for a flat {usd(OFFERS.fix.cents).replace(".00", "")}. The scope is confirmed with you first.</li><li>Can I text or email you the link?</li></ol><p className="earn-note">If they ask who does the work, say Koinophobia Labs, the company that runs Way In. If they say stop, say okay and mark Do not contact.</p></section>
        <section className="earn-card"><h2>Your links</h2><p>You get {data.pct}% of each sale.</p>{(Object.keys(OFFERS) as EarnOffer[]).map(id => <div className="earn-linkrow" key={id}><p><b>{OFFERS[id].name}</b><small>{usd(OFFERS[id].cents).replace(".00", "")} · you earn {usd(Math.round(OFFERS[id].cents * data.pct / 100))}</small></p><Copy text={payLink(data.code, id)} label="Copy link" /></div>)}</section>
        <section className="earn-card"><h2>Sales</h2>{data.sales.length ? <ul className="earn-sales">{data.sales.map((s, i) => <li key={i}><span>{s.business}<small>{OFFERS[s.offer].name}{s.refunded ? " · refunded" : ""}</small></span><b className={s.refunded ? "is-refunded" : ""}>{usd(Math.round(s.cents * data.pct / 100))}</b></li>)}</ul> : <p>None yet.</p>}</section>
        {line && <section className="earn-card earn-resume"><p className="eyebrow">For your resume</p><p>{line}</p><Copy text={line} label="Copy for Way In" /></section>}</aside></div></>}
  </div>;
}
