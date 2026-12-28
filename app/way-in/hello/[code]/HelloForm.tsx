"use client";
import { useState } from "react";
import { post, problem } from "../../earn/post";
export function HelloForm({ code, ask, needsSite, business, demo, payNow }: { code: string; ask: string; needsSite: boolean; business: boolean; demo: boolean; payNow: boolean }) {
  const [state, set] = useState<"form" | "sent" | "no">("form"), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const send = async (body: Record<string, unknown>, next: "sent" | "no") => {
    if (demo) return setError("This is a preview. Nothing was sent.");
    setBusy(true); setError("");
    try { await post(`/api/way-in-hello/${encodeURIComponent(code)}`, body); if (next === "sent" && payNow) location.reload(); else set(next); } catch (e) { setError(problem(e)); } finally { setBusy(false); }
  };
  if (state === "sent") return <div className="earn-card" role="status"><h2>Blake has it.</h2><p>He&apos;ll contact you himself. Nothing is owed unless you agree to a price.</p></div>;
  if (state === "no") return <div className="earn-card" role="status"><h2>No problem.</h2><p>We won&apos;t contact you.</p></div>;
  return <form className="earn-form earn-card" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); void send({ ...Object.fromEntries(f), contact: f.get("contact") === "on" }, "sent"); }}>
    <label>{ask}<textarea name="need" rows={4} maxLength={2000} required /></label>
    {(needsSite || business) && <label>{needsSite ? "Your website" : "Your website, if you have one"}<input name="website" inputMode="url" autoCapitalize="none" maxLength={500} required={needsSite} /></label>}
    <label>When do you want it?<select name="timing" defaultValue="Not sure yet"><option>As soon as possible</option><option>In the next month</option><option>In the next 3 months</option><option>Not sure yet</option></select></label>
    <label>Your name<input name="name" autoComplete="name" maxLength={120} required /></label>
    <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
    <label>Phone, if you&apos;d rather talk<input name="phone" type="tel" autoComplete="tel" maxLength={40} /></label>
    <label className="earn-check"><input type="checkbox" name="contact" required /><span>Blake or his team can contact me about this.</span></label>
    {error && <p className="earn-error" role="alert">{error}</p>}
    <div className="earn-row"><button className="earn-button" disabled={busy}>{busy ? "Sending…" : payNow ? "Next" : "Send to Blake"}</button><button type="button" className="earn-link" disabled={busy} onClick={() => send({ no: true }, "no")}>No thanks</button></div>
  </form>;
}
