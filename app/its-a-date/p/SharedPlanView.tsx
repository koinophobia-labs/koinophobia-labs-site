"use client";

import { useEffect, useState } from "react";
import { ITS_A_DATE_PATH } from "@/lib/its-a-date";
import {
  buildReplyLink,
  cleanWord,
  decodePlanFragment,
  displayDate,
  displayTime,
  makeReply,
  MAX_WORD_CHARS,
  paintingFor,
  type DecodeFailure,
  type SharedPlan,
} from "@/lib/its-a-date-share";

// The plan is the URL fragment. It is read and decoded here, in the browser,
// and only ever turned back into a reply link. It is never sent to the
// server, logged, stored, or passed to analytics. Every string from the link
// is rendered as React text, never as HTML.

type State = { status: "loading" } | { status: "error"; reason: DecodeFailure } | { status: "ready"; plan: SharedPlan };
type Reactions = Record<string, { h: boolean; w: string }>;

const ERRORS: Record<DecodeFailure, { title: string; body: string }> = {
  missing: { title: "There's no plan in this link", body: "Ask the person who sent it to share the plan again from It's a Date." },
  "too-long": { title: "This link is too long to open", body: "Ask the person who sent it to share the plan again from It's a Date." },
  malformed: { title: "This plan link looks incomplete", body: "Some of it may have been cut off. Ask the person who sent it for a fresh link." },
};

export default function SharedPlanView() {
  const [state, setState] = useState<State>({ status: "loading" });

  useEffect(() => {
    let current = 0;
    const read = () => {
      const run = ++current;
      decodePlanFragment(window.location.hash).then(result => {
        if (run !== current) return;
        setState(result.ok ? { status: "ready", plan: result.value } : { status: "error", reason: result.reason });
      });
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);

  if (state.status === "loading") return <p className="iad-plan__status" role="status">Opening the plan…</p>;
  if (state.status === "error") {
    const copy = ERRORS[state.reason];
    return <section className="iad-plan__empty">
      <h1 className="iad-page__title">{copy.title}</h1>
      <p className="iad-page__lede">{copy.body}</p>
      <GetTheApp />
    </section>;
  }
  return <PlanCards key={state.plan.id} plan={state.plan} />;
}

function PlanCards({ plan }: { plan: SharedPlan }) {
  const [reactions, setReactions] = useState<Reactions>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [note, setNote] = useState<{ text: string; link?: string } | null>(null);
  const [sending, setSending] = useState(false);

  const date = displayDate(plan.d);
  const reply = makeReply(plan, name, reactions);
  const update = (id: string, change: Partial<{ h: boolean; w: string }>) =>
    setReactions(prev => ({ ...prev, [id]: { ...(prev[id] ?? { h: false, w: "" }), ...change } }));

  async function sendBack() {
    setSending(true);
    setNote(null);
    try {
      const link = await buildReplyLink(reply);
      if (!link) { setNote({ text: "That's a lot of words for one link. Shorten one and try again." }); return; }
      if (typeof navigator.share === "function") {
        try {
          await navigator.share({ title: "It's a Date", text: plan.t ? `My hearts for ${plan.t}` : "My hearts for our plan", url: link });
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === "AbortError") return;
        }
      }
      try {
        await navigator.clipboard.writeText(link);
        setNote({ text: "Link copied. Paste it back to them in your chat." });
      } catch {
        setNote({ text: "Copy this link and send it back:", link });
      }
    } finally {
      setSending(false);
    }
  }

  return <>
    <header className="iad-plan__head">
      <p className="iad-page__eyebrow">{plan.from ? `${plan.from} planned a date` : "A date plan for you"}</p>
      <h1 className="iad-page__title">{plan.t || "Our date"}</h1>
      {date ? <p className="iad-plan__date">{date}</p> : null}
      <p className="iad-page__lede">Tap the heart on anything you love, add a word, then send it back.</p>
    </header>

    <ol className="iad-plan__stops">
      {plan.s.map(stop => {
        const reaction = reactions[stop.id] ?? { h: false, w: "" };
        const time = displayTime(stop.at);
        const open = editing === stop.id;
        return <li key={stop.id} className="iad-stop">
          <div className="iad-stop__art">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={paintingFor(stop.k)} width={800} height={600} alt="" loading="lazy" decoding="async" />
            <div className="iad-stop__text">
              {time ? <p className="iad-stop__time">{time}</p> : null}
              <h2 className="iad-stop__name">{stop.n}</h2>
              {stop.a ? <p className="iad-stop__area">{stop.a}</p> : null}
            </div>
            <button
              type="button"
              className="iad-stop__heart"
              aria-pressed={reaction.h}
              aria-label={reaction.h ? `Remove heart from ${stop.n}` : `Heart ${stop.n}`}
              onClick={() => update(stop.id, { h: !reaction.h })}
            >
              <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 8 3.4 4.5 6.9 4.5c2.1 0 3.6 1.2 5.1 3 1.5-1.8 3-3 5.1-3 3.5 0 5.5 3.5 4.2 6.8-1.8 4.6-9.3 9.2-9.3 9.2z" /></svg>
            </button>
          </div>
          {open
            ? <label className="iad-stop__word">
                <span className="iad-visually-hidden">A word about {stop.n}</span>
                <input
                  type="text"
                  autoFocus
                  maxLength={MAX_WORD_CHARS}
                  value={reaction.w}
                  placeholder="we HAVE to"
                  enterKeyHint="done"
                  onChange={event => update(stop.id, { w: event.target.value })}
                  onBlur={() => { update(stop.id, { w: cleanWord(reaction.w) }); setEditing(null); }}
                  onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
                />
                <span className="iad-stop__count" aria-hidden="true">{Array.from(reaction.w).length}/{MAX_WORD_CHARS}</span>
              </label>
            : <button type="button" className="iad-stop__add" onClick={() => setEditing(stop.id)}>
                {reaction.w ? <span className="iad-stop__said">&ldquo;{reaction.w}&rdquo;</span> : "Add a word"}
              </button>}
        </li>;
      })}
    </ol>

    <section className="iad-plan__send">
      <label className="iad-plan__name">
        <span>Your first name <span className="iad-plan__optional">(optional)</span></span>
        <input type="text" autoComplete="given-name" maxLength={40} value={name} onChange={event => setName(event.target.value)} />
      </label>
      <button type="button" className="iad-page__button iad-page__button--primary" disabled={sending || reply.r.length === 0} onClick={sendBack}>
        Send back
      </button>
      {reply.r.length === 0 ? <p className="iad-plan__hint">Heart a stop or add a word first.</p> : null}
      {note
        ? <div className="iad-plan__note" role="status">
            <p>{note.text}</p>
            {note.link ? <input type="text" readOnly value={note.link} onFocus={event => event.currentTarget.select()} aria-label="Reply link" /> : null}
          </div>
        : null}
    </section>

    <GetTheApp />
  </>;
}

function GetTheApp() {
  return <p className="iad-plan__app">
    Plan your own with It&rsquo;s a Date. <a className="iad-plan__app-link" href={ITS_A_DATE_PATH}>Get the app</a>
  </p>;
}
