import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import StudioMark from "@/components/brand/StudioMark";
import { appHomes } from "@/lib/app-homes";

export function Shell({ children, right, pay = false, intro = false }: { children: ReactNode; right?: ReactNode; pay?: boolean; intro?: boolean }) {
  const c = appHomes["way-in"].colors;
  const style = { "--app-paper": c.paper, "--app-ink": c.ink, "--app-accent": c.accent, "--app-surface": c.surface, "--app-muted": c.muted } as CSSProperties;
  return <div className="app-home app-home--way-in earn" style={style}>
    <a className="app-home__skip" href="#earn-main">Skip to content</a>
    <header className="earn-bar"><Link href={pay ? "/way-in" : "/way-in/earn"} className="studio-brand"><StudioMark size={32} /><span>{pay ? "Way In" : "Way In · Earn"}</span></Link><nav aria-label="Earn">{right}</nav></header>
    <main id="earn-main">{children}</main>
    <footer className="earn-foot"><span>Way In, by Koinophobia Labs</span>{!pay && <Link href="/way-in/earn/rules">Rules</Link>}<Link href={intro ? "/way-in/privacy" : "/way-in/earn/privacy"}>Privacy</Link><Link href="/way-in/support">Support</Link></footer>
  </div>;
}
