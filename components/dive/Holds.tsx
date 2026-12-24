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

/** The opening of the manga, bound like the paperback: page 1 on the right, forward is the right arrow. */
export function BookHold({ title, cover, back, spine, pages }: { title: string; cover: string; back: string; spine: string; pages: string[] }) {
  const leaves = pages.length / 2;
  const [{ leaf, over }, setPlace] = useState({ leaf: 0, over: false });
  const ref = useRef<HTMLDivElement>(null);
  // After the last page comes the back cover; any move from there turns the book round again.
  const go = useCallback((by: number) => setPlace((p) => {
    if (p.over) return { ...p, over: false };
    if (p.leaf + by > leaves) return { ...p, over: true };
    return { leaf: Math.max(0, p.leaf + by), over: false };
  }), [leaves]);

  useEffect(() => {
    const el = ref.current;
    const onTurn = (e: Event) => go((e as CustomEvent<number>).detail);
    el?.addEventListener("dive:turn", onTurn);
    return () => el?.removeEventListener("dive:turn", onTurn);
  }, [go]);

  const front = { src: cover, alt: `${title} cover` };
  const spread = over
    ? [{ src: back, alt: `${title} back cover` }, front]
    : [
        leaf === 0 ? front : { src: pages[leaf * 2 - 1], alt: `${title}, page ${leaf * 2}` },
        pages[leaf * 2] ? { src: pages[leaf * 2], alt: `${title}, page ${leaf * 2 + 1}` } : null,
      ];
  const place = over ? "Back cover" : leaf === 0 ? "Turn the page" : leaf < leaves ? `Pages ${leaf * 2}–${leaf * 2 + 1}` : `Page ${leaf * 2}`;
  return (
    <div className="dv__reader" role="group" aria-label={`Read the opening of ${title}`}>
      <div ref={ref} className="dv__hold dv__hold--book" data-hold="book" data-leaf={leaf} data-side={over ? 1 : 0} data-cover={cover} data-back={back} data-spine={spine} data-pages={pages.join("|")}
        onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); go(e.clientX < r.left + r.width / 2 ? -1 : 1); }}>
        {spread.map((p, i) => p ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} className="dv__flat dv__flat--book" src={p.src} alt={p.alt} width={900} height={1350} loading="lazy" decoding="async" />
        ) : null)}
      </div>
      <div className="dv__pager">
        <button type="button" onClick={() => go(-1)} aria-disabled={leaf === 0 && !over} aria-label="Previous pages"><ChevronLeft size={20} aria-hidden="true" /></button>
        <span aria-live="polite">{place}</span>
        <button type="button" onClick={() => { if (!over) go(1); }} aria-disabled={over} aria-label="Next pages"><ChevronRight size={20} aria-hidden="true" /></button>
        <button type="button" className="dv__turn" onClick={() => setPlace((p) => ({ ...p, over: !p.over }))}>{over ? "Back to the pages" : "See the back"}</button>
      </div>
    </div>
  );
}

/** Closed books standing side by side. A tap or the button turns them over; a drag spins them. */
export function CoverHold({ title, covers }: { title: string; covers: { name: string; front: string; back: string; spine: string }[] }) {
  const [over, setOver] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    const onSide = (e: Event) => setOver((e as CustomEvent<number>).detail === 1);
    el?.addEventListener("dive:side", onSide);
    return () => el?.removeEventListener("dive:side", onSide);
  }, []);
  return (
    <div className="dv__reader" role="group" aria-label={`${title} covers`}>
      <div ref={ref} className="dv__hold dv__hold--covers" data-hold="covers" data-side={over ? 1 : 0} data-covers={covers.map((c) => [c.front, c.back, c.spine].join(",")).join("|")} onClick={() => setOver((v) => !v)}>
        {covers.map((c) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={c.name} className="dv__flat dv__flat--cover" src={over ? c.back : c.front} alt={`${title}, ${c.name} ${over ? "back cover" : "cover"}`} width={900} height={1350} loading="lazy" decoding="async" />
        ))}
      </div>
      <div className="dv__pager">
        <button type="button" className="dv__turn" onClick={() => setOver((v) => !v)}>{over ? "See the fronts" : "See the backs"}</button>
      </div>
    </div>
  );
}
