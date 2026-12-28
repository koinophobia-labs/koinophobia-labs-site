"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { EarnerRow } from "@/lib/earn/store";
const usd = (c: number) => (c / 100).toLocaleString("en-US", { style: "currency", currency: "USD" });
export function Earners({ people }: { people: EarnerRow[] }) {
  const router = useRouter(), [busy, setBusy] = useState(false), [note, setNote] = useState(""), [link, setLink] = useState("");
  const act = async (id: string, action: string, more = {}) => {
    setBusy(true); setNote(""); setLink("");
    try {
      const r = await fetch("/team/api/earners", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action, ...more }) }), b = await r.json();
      if (!r.ok) throw Error(b.error);
      if (b.token) setLink(`${location.origin}/way-in/earn/sign-in#${b.token}`); else setNote("Saved.");
      router.refresh();
    } catch (e) { setNote(e instanceof Error ? e.message : "Try again."); } finally { setBusy(false); }
  };
  const sum = (k: "coach" | "referrer") => people.reduce((n, p) => n + p[k], 0);
  return <><p>Jayvon&apos;s 10%: <b>{usd(sum("coach"))}</b> · Messiah&apos;s 10%: <b>{usd(sum("referrer"))}</b> (totals from paid sales, tracked here only)</p>
    {link && <p role="status">Approved. Send them this link. It works once, for 7 days:<br /><input readOnly value={link} aria-label="Sign-in link" onFocus={e => e.target.select()} style={{ width: "100%" }} /></p>}
    {note && <p role="status">{note}</p>}{!people.length && <p>No applications yet.</p>}
    {people.map(p => { const owed = p.earned - p.paid; return <section key={p.id} style={{ borderTop: "1px solid", padding: "20px 0" }}><h2>{p.name} · {p.status}</h2><p>{p.email} · {p.city}{p.referred && " · from Messiah"}{p.status === "active" && !p.trained && " · practice not done"}</p><p>{p.why}</p>
      <p>{p.sales} paid {p.sales === 1 ? "sale" : "sales"} · earned {usd(p.earned)} · paid {usd(p.paid)} · {owed < 0 ? `owes back ${usd(-owed)}` : `owed ${usd(owed)}`}</p>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        {(p.status === "applied" || p.status === "paused") && <button className="team-button" disabled={busy} onClick={() => act(p.id, "approve")}>{p.status === "applied" ? "Approve" : "Turn back on"}</button>}
        {p.status === "active" && <button className="team-button" disabled={busy} onClick={() => act(p.id, "pause")}>Pause</button>}
        {owed > 0 && <button className="team-button" disabled={busy} onClick={() => { if (confirm(`Record that you already paid ${p.name} ${usd(owed)}? This doesn't send money.`)) void act(p.id, "payout", { cents: owed }); }}>Record {usd(owed)} paid</button>}
        {p.status !== "removed" && <button className="team-button" disabled={busy} onClick={() => { if (confirm(`Remove ${p.name}?`)) void act(p.id, "remove"); }}>Remove</button>}</div></section>; })}</>;
}
