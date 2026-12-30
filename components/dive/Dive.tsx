"use client";

import { useEffect, useRef } from "react";
import type { KoiFiles, World } from "./world";

type Mode = "pending" | "3d" | "still";

function koiFiles(): Promise<KoiFiles> {
  const skin = new Image();
  // A phone draws the koi small; the half-size skin looks the same there.
  skin.src = window.matchMedia("(max-width: 900px)").matches ? "/dive/koi-detail-small.webp" : "/dive/koi-detail.webp";
  return Promise.all([
    fetch("/dive/koi.bin").then((r) => { if (!r.ok) throw new Error("koi"); return r.arrayBuffer(); }),
    skin.decode().then(() => skin),
  ]);
}

/**
 * Goes behind the homepage and every tab.
 * Decides whether this visitor gets the 3D world, loads it after the words are
 * on screen, and keeps the journey map current. Without it the page is
 * complete: every app, cover and link is ordinary HTML.
 */
export default function Dive() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const root = canvas?.closest<HTMLElement>(".dv");
    if (!canvas || !root) return;

    // On a tab every section is a stop, so the koi has somewhere to be.
    const tab = root.classList.contains("dv--tab");
    if (tab) root.querySelectorAll<HTMLElement>("main > :not([data-stop])").forEach((el, i) => { el.dataset.stop = i ? "work" : "surface"; });

    // ---- Where the visitor is ---------------------------------------------
    let current = "";
    const mark = (id: string) => {
      if (id === current) return;
      current = id;
      // The analytics bridge turns this into journey_depth, once per stop.
      if (!tab) window.dispatchEvent(new CustomEvent("koinophobia:destination", { detail: { id, motion: root.dataset.world ?? "pending" } }));
      for (const link of root.querySelectorAll<HTMLElement>("[data-stop-link]")) {
        if (link.dataset.stopLink === id) link.setAttribute("aria-current", "location");
        else link.removeAttribute("aria-current");
      }
    };
    const watch = new IntersectionObserver(
      (entries) => { for (const e of entries) if (e.isIntersecting) mark((e.target as HTMLElement).dataset.stop!); },
      { rootMargin: "-48% 0px -48% 0px" },
    );
    root.querySelectorAll("[data-stop]").forEach((el) => watch.observe(el));

    // ---- Which version ----------------------------------------------------
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)");
    let world: World | null = null;
    let turn = 0;
    const set = (mode: Mode) => { root.dataset.world = mode; };
    const constrained = () => {
      const net = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
      return net?.saveData === true || /^(slow-2g|2g)$/.test(net?.effectiveType ?? "");
    };
    const still = () => { turn++; world?.stop(); world = null; set("still"); };
    const decide = async () => {
      if (calm.matches || constrained()) return still();
      const mine = ++turn;
      set("pending");
      try {
        const files = koiFiles();
        files.catch(() => {});
        const { startWorld } = await import("./world");
        if (mine !== turn) return;
        const made = await startWorld(root, canvas, still, files);
        if (mine !== turn) return made.stop();
        world = made;
        set("3d");
      } catch {
        // No WebGL, or a file failed: the still page is the page.
        if (mine === turn) still();
      }
    };
    // A phone can take the 3D away while the visitor is in another app, or be busy for a while. Try again, a few times.
    let retries = 0;
    const again = () => {
      if (document.hidden || root.dataset.world !== "still" || retries >= 3) return;
      retries++;
      void decide();
    };
    canvas.addEventListener("webglcontextrestored", again);
    document.addEventListener("visibilitychange", again);
    // In-page links glide only once the visitor is using the page, so a direct
    // link to a section lands there instead of travelling.
    const glide = () => { root.dataset.glide = ""; };
    root.addEventListener("pointerdown", glide, { once: true });
    root.addEventListener("keydown", glide, { once: true });
    // Words and pictures first; the 3D code waits for the page to finish.
    const begin = () => { timer = window.setTimeout(decide, 60); };
    let timer = 0;
    if (document.readyState === "complete") begin();
    else window.addEventListener("load", begin, { once: true });
    calm.addEventListener("change", decide);

    return () => {
      turn++;
      root.removeEventListener("pointerdown", glide);
      root.removeEventListener("keydown", glide);
      window.clearTimeout(timer);
      window.removeEventListener("load", begin);
      calm.removeEventListener("change", decide);
      canvas.removeEventListener("webglcontextrestored", again);
      document.removeEventListener("visibilitychange", again);
      watch.disconnect();
      world?.stop();
      delete root.dataset.world;
      delete root.dataset.glide;
    };
  }, []);

  return (
    <div className="dv__world" aria-hidden="true">
      {/* First paint, before the 3D arrives; also the whole backdrop in still mode. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="dv__poster" src="/koi/poster-surface.webp" alt="" width={1280} height={720} fetchPriority="high" decoding="async" />
      <canvas ref={canvasRef} />
    </div>
  );
}
