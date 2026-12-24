"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/* The parts of the page a visitor can pick up. Each is ordinary, usable HTML;
   when the 3D world is running it draws its object over the same spot. */

/** An app on the phone. A tap shows the next real screen; a drag spins it. */
export function PhoneHold({ name, shots, accent, priority }: { name: string; shots: string[]; accent: string; priority?: boolean }) {
  const [shot, setShot] = useState(0);
  const picture = (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="dv__flat dv__flat--phone" src={shots[shot]} alt={`${name} app screen`} width={600} height={1304} loading={priority ? "eager" : "lazy"} decoding="async" />
  );
  const data = { "data-hold": "phone", "data-shot": shot, "data-shots": shots.join("|"), "data-accent": accent };
  if (shots.length < 2) return <div className="dv__hold dv__hold--phone" {...data}>{picture}</div>;
  return (
    <button type="button" className="dv__hold dv__hold--phone" {...data} aria-label={`${name}: show the next screen`} onClick={() => setShot((n) => (n + 1) % shots.length)}>
      {picture}
    </button>
  );
}

/** The opening of the manga. Reads right to left, so forward is the left arrow. */
export function BookHold({ title, cover, pages }: { title: string; cover: string; pages: string[] }) {
  const leaves = pages.length / 2;
  const [leaf, setLeaf] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const go = useCallback((by: number) => setLeaf((n) => Math.min(leaves, Math.max(0, n + by))), [leaves]);

  useEffect(() => {
    const el = ref.current;
    const onTurn = (e: Event) => go((e as CustomEvent<number>).detail);
    el?.addEventListener("dive:turn", onTurn);
    return () => el?.removeEventListener("dive:turn", onTurn);
  }, [go]);

  // Right to left: the earlier page sits on the right, the next one on the left.
  const right = leaf === 0 ? { src: cover, alt: `${title} cover` } : { src: pages[leaf * 2 - 1], alt: `${title}, page ${leaf * 2}` };
  const left = pages[leaf * 2] ? { src: pages[leaf * 2], alt: `${title}, page ${leaf * 2 + 1}` } : null;
  return (
    <div className="dv__reader" role="group" aria-label={`Read the opening of ${title}`}>
      <div ref={ref} className="dv__hold dv__hold--book" data-hold="book" data-leaf={leaf} data-cover={cover} data-pages={pages.join("|")}
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); go(e.clientX < r.left + r.width / 2 ? 1 : -1); }}>
        {[left, right].map((p, i) => p ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} className="dv__flat dv__flat--book" src={p.src} alt={p.alt} width={900} height={1350} loading="lazy" decoding="async" />
        ) : null)}
      </div>
      <div className="dv__pager">
        <button type="button" onClick={() => go(1)} aria-disabled={leaf >= leaves} aria-label="Next pages"><ChevronLeft size={20} aria-hidden="true" /></button>
        <span aria-live="polite">{leaf === 0 ? "Turn the page" : left ? `Pages ${leaf * 2}–${leaf * 2 + 1}` : `Page ${leaf * 2}`}</span>
        <button type="button" onClick={() => go(-1)} aria-disabled={leaf === 0} aria-label="Previous pages"><ChevronRight size={20} aria-hidden="true" /></button>
      </div>
    </div>
  );
}

/** Closed books standing side by side. A drag spins them. */
export function CoverHold({ covers }: { covers: { src: string; alt: string }[] }) {
  return (
    <div className="dv__hold dv__hold--covers" data-hold="covers" data-covers={covers.map((c) => c.src).join("|")}>
      {covers.map((c) => (
        // eslint-disable-next-line @next/next/no-img-element
        <img key={c.src} className="dv__flat dv__flat--cover" src={c.src} alt={c.alt} width={900} height={1350} loading="lazy" decoding="async" />
      ))}
    </div>
  );
}
