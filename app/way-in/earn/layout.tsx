import type { Metadata } from "next";
import "@/components/apps/app-home.css";
import "./earn.css";
import { notFound } from "next/navigation";
import { earnEnabled } from "@/lib/earn/web";
export const metadata: Metadata = { title: "Earn with Way In", description: "Sell website repairs through Way In and keep 30% of each sale.", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";
export default function Layout({ children }: { children: React.ReactNode }) {
  if (!earnEnabled()) notFound();
  return children;
}
