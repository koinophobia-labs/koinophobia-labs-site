import type { ReactNode } from "react";
import { Shell } from "@/app/way-in/earn/Shell";
import { WORK_BY } from "@/lib/earn/brand";
// The same two font classes as app/way-in/layout.tsx. Styles load from app/pay/layout.tsx.
const fonts = "instrument_sans_b2632be1-module__skqw7a__variable source_serif_4_4d4514f4-module__0ePVba__variable";
export function WayInPay({ title, children }: { title: string; children: ReactNode }) {
  return <div className={fonts}><Shell pay><section className="earn-narrow earn-pay"><p className="eyebrow">Way In · Secure payment</p><h1>{title}</h1>{children}<p className="earn-note">{WORK_BY} <a href="mailto:blake@koinophobialabs.com">blake@koinophobialabs.com</a></p></section></Shell></div>;
}
