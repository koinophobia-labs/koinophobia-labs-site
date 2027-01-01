import type { Metadata } from "next";
import Link from "next/link";
import StudioLink from "@/components/brand/StudioLink";
import { TERMS, TERMS_DATE } from "@/lib/terms";
export const metadata: Metadata = { title: "Terms and Conditions", description: "The terms for Koinophobia Labs apps and websites.", alternates: { canonical: "/terms" } };
export default function Terms() {
  return <main className="legal-page">
    <StudioLink /><Link className="legal-back" href="/">← Koinophobia Labs</Link><h1>Terms and Conditions</h1><p className="legal-note">Updated {TERMS_DATE} · <Link href="/privacy">Privacy Policy</Link></p>
    {TERMS.map(t => <section key={t.id} id={t.id}><h2>{t.title}</h2>{t.text.map(p => <p key={p}>{p}</p>)}</section>)}
  </main>;
}
