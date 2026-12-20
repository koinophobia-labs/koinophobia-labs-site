"use client";

import { track } from "@vercel/analytics";
import { FormEvent, useState } from "react";
import { BETA_PLATFORMS } from "@/lib/martial-god-beta";

type State = { status: "idle" | "submitting" } | { status: "sent"; again: boolean } | { status: "error"; message: string };

export default function BetaForm() {
  const [state, setState] = useState<State>({ status: "idle" });
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setState({ status: "submitting" });
    setErrors({});
    try {
      const response = await fetch("/api/beta", { method: "POST", body: new FormData(event.currentTarget) });
      const body = await response.json().catch(() => ({}));
      if (response.ok && body.ok) {
        setState({ status: "sent", again: Boolean(body.alreadySignedUp) });
        track("potmg_beta_signup");
        return;
      }
      setErrors(body.errors || {});
      setState({ status: "error", message: body.message || "Something went wrong. Please try again." });
    } catch {
      setState({ status: "error", message: "Couldn't reach the server. Check your connection and try again." });
    }
  }

  if (state.status === "sent") {
    return (
      <div className="potmg-sent" role="status">
        <p className="potmg-sent-title">{state.again ? "You're already on the list." : "You're on the list."}</p>
        <p>We&rsquo;ll email you when the multiplayer beta opens.</p>
      </div>
    );
  }

  const busy = state.status === "submitting";
  return (
    <form className="potmg-form" onSubmit={submit} noValidate>
      <label>
        Email
        <input name="email" type="email" autoComplete="email" required aria-invalid={Boolean(errors.email)} />
        {errors.email && <span className="potmg-err">{errors.email}</span>}
      </label>
      <fieldset aria-invalid={Boolean(errors.platform)}>
        <legend>Where would you play?</legend>
        <div className="potmg-chips">
          {BETA_PLATFORMS.map((p, i) => (
            <label key={p} className="potmg-chip">
              <input type="radio" name="platform" value={p} defaultChecked={i === 0} />
              <span>{p}</span>
            </label>
          ))}
        </div>
        {errors.platform && <span className="potmg-err">{errors.platform}</span>}
      </fieldset>
      <label>
        Name <span className="potmg-opt">(optional)</span>
        <input name="name" autoComplete="given-name" maxLength={80} />
      </label>
      <label>
        Fighting games you play <span className="potmg-opt">(optional)</span>
        <input name="games" maxLength={300} placeholder="Street Fighter, Tekken, Mortal Kombat…" />
        {errors.games && <span className="potmg-err">{errors.games}</span>}
      </label>
      <input className="potmg-hp" name="companyWebsite" tabIndex={-1} autoComplete="off" aria-hidden="true" />
      <button type="submit" disabled={busy}>{busy ? "Signing you up…" : "Join the beta"}</button>
      {state.status === "error" && <p className="potmg-err" role="alert">{state.message}</p>}
      <p className="potmg-fine">We only use your email to invite you to the beta. No spam.</p>
    </form>
  );
}
