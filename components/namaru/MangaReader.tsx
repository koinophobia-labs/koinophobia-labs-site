"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { NAMARU_FREE_CHAPTERS, NAMARU_PAGES, type NamaruStore } from "@/lib/namaru";

/**
 * Right-to-left manga reader. "Next" is on the LEFT, like a printed manga:
 * tap the left half, press the left arrow, or swipe right to go forward.
 * After the last free page it shows where to buy the rest.
 */
export default function MangaReader({ stores }: { stores: NamaruStore[] }) {
  const total = NAMARU_PAGES.length;
  const [index, setIndex] = useState(0); // index === total is the "keep reading" screen
  const touchX = useRef<number | null>(null);
  const top = useRef<HTMLDivElement>(null);

  const go = useCallback(
    (to: number) => {
      const next = Math.max(0, Math.min(total, to));
      setIndex(next);
      top.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    },
    [total],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && ["INPUT", "SELECT", "TEXTAREA"].includes(target.tagName)) return;
      if (event.key === "ArrowLeft") go(index + 1);
      if (event.key === "ArrowRight") go(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, index]);

  const page = NAMARU_PAGES[index];
  const upcoming = NAMARU_PAGES[index + 1];
  const done = index >= total;

  return (
    <section className="namaru-reader" aria-label="Read chapters 1 to 3" ref={top}>
      <div className="namaru-bar">
        <label className="namaru-chapter">
          <span className="sr-only">Chapter</span>
          <select
            value={done ? "end" : String(page.chapter)}
            onChange={(e) => {
              if (e.target.value === "end") return go(total);
              const ch = Number(e.target.value);
              go(NAMARU_PAGES.findIndex((p) => p.chapter === ch));
            }}
          >
            {NAMARU_FREE_CHAPTERS.map((c) => (
              <option key={c.number} value={c.number}>
                Chapter {c.number}
              </option>
            ))}
            <option value="end">Keep reading</option>
          </select>
        </label>
        <span className="namaru-count" aria-live="polite">
          {done ? "End of the free chapters" : `Page ${index + 1} of ${total}`}
        </span>
      </div>

      <div
        className="namaru-stage"
        onTouchStart={(e) => (touchX.current = e.touches[0].clientX)}
        onTouchEnd={(e) => {
          if (touchX.current === null) return;
          const dx = e.changedTouches[0].clientX - touchX.current;
          touchX.current = null;
          if (dx > 50) go(index + 1);
          else if (dx < -50) go(index - 1);
        }}
      >
        {done ? (
          <div className="namaru-end">
            <p className="k">You finished the free chapters</p>
            <h2>Namaru&apos;s story keeps going.</h2>
            <p className="lede">Chapters 4 to 10 are in the full volume.</p>
            <StoreList stores={stores} />
            <button type="button" className="btn" onClick={() => go(0)}>
              Start over
            </button>
          </div>
        ) : (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={page.src}
              src={page.src}
              alt={`Chapter ${page.chapter}, page ${page.page}`}
              width={1000}
              height={1500}
              className="namaru-page"
              draggable={false}
            />
            <button type="button" className="namaru-hit namaru-hit--next" aria-label="Next page" onClick={() => go(index + 1)} />
            <button
              type="button"
              className="namaru-hit namaru-hit--prev"
              aria-label="Previous page"
              onClick={() => go(index - 1)}
              disabled={index === 0}
            />
            {upcoming && <link rel="preload" as="image" href={upcoming.src} />}
          </>
        )}
      </div>

      <div className="namaru-nav">
        <button type="button" className="btn btn--primary" onClick={() => go(index + 1)} disabled={done}>
          ← Next
        </button>
        <button type="button" className="btn" onClick={() => go(index - 1)} disabled={index === 0}>
          Back →
        </button>
      </div>
      <p className="namaru-hint">Manga reads right to left: tap the left side, press ←, or swipe right to turn the page.</p>
    </section>
  );
}

export function StoreList({ stores }: { stores: NamaruStore[] }) {
  return (
    <ul className="namaru-stores">
      {stores.map((s) => (
        <li key={`${s.name}-${s.format}`}>
          {s.url ? (
            <a className="namaru-store namaru-store--live" href={s.url} target="_blank" rel="noopener noreferrer">
              <b>{s.name}</b>
              <span>{s.format}</span>
            </a>
          ) : (
            <span className="namaru-store" aria-disabled="true">
              <b>{s.name}</b>
              <span>
                {s.format} · {s.status}
              </span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
