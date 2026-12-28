"use client";
import { useState, useSyncExternalStore } from "react";
import { post, problem } from "../post";
// The link's secret stays after the # so it never reaches server logs, and it's
// only used on a tap: email scanners that open links can't burn it.
const listen = (f: () => void) => { window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f); };
export function SignIn() {
  const secret = useSyncExternalStore(listen, () => window.location.hash.slice(1), () => "");
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [bad, setBad] = useState(false);
  const run = async (work: () => Promise<void>) => { setBusy(true); setMessage(""); setBad(false); try { await work(); } catch (e) { setBad(true); setMessage(problem(e)); } finally { setBusy(false); } };
  return <div className="earn-card earn-form">
    {secret && <button className="earn-button" disabled={busy} onClick={() => run(async () => { await post("/way-in/earn/api/sign-in", { token: secret }); window.location.replace("/way-in/earn/desk"); })}>Open my desk</button>}
    <form className="earn-form" onSubmit={e => { e.preventDefault(); const email = new FormData(e.currentTarget).get("email"); void run(async () => { await post("/way-in/earn/api/link", { email }); setMessage("If you're approved, a link is on its way. It works for 15 minutes."); }); }}>
      <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
      <button className={secret ? "earn-button earn-quiet" : "earn-button"} disabled={busy}>Email me a link</button>
    </form>
    {message && <p role={bad ? "alert" : "status"} className={bad ? "earn-error" : ""}>{message}</p>}
  </div>;
}
