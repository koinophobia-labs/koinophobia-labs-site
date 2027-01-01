"use client";
import { useState } from "react";
import Link from "next/link";
import { post, problem } from "./post";
export function ApplyForm({ from }: { from: string }) {
  const [state, set] = useState({ busy: false, done: false, error: "" });
  if (state.done) return <div className="earn-card" role="status"><h3>Got it.</h3><p>Blake reads every application. If it&apos;s a yes, you&apos;ll get a sign-in link.</p></div>;
  return <form className="earn-form earn-card" onSubmit={async e => {
    e.preventDefault(); const f = new FormData(e.currentTarget); set({ busy: true, done: false, error: "" });
    try { await post("/way-in/earn/api/apply", { name: f.get("name"), email: f.get("email"), city: f.get("city"), why: f.get("why"), company: f.get("company"), adult: f.has("adult"), terms: f.has("terms"), from }); set({ busy: false, done: true, error: "" }); }
    catch (x) { set({ busy: false, done: false, error: problem(x) }); }
  }}>
    <label>Name<input name="name" autoComplete="name" maxLength={120} required /></label>
    <label>Company email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
    <label>City and state<input name="city" maxLength={120} required /></label>
    <label>Why do you want to sell?<textarea name="why" rows={3} maxLength={600} required /></label>
    <label className="earn-trap" aria-hidden="true">Company<input name="company" tabIndex={-1} autoComplete="off" /></label>
    <label className="earn-check"><input type="checkbox" name="adult" required /><span>I&apos;m 18 or older and live in the US.</span></label>
    <label className="earn-check"><input type="checkbox" name="terms" required /><span>I agree to the <Link href="/way-in/earn/rules">rules</Link> and have read the <Link href="/way-in/earn/privacy">privacy page</Link>.</span></label>
    {state.error && <p className="earn-error" role="alert">{state.error}</p>}
    <button className="earn-button" disabled={state.busy}>{state.busy ? "Sending…" : "Send application"}</button>
  </form>;
}
