import { itsADateCta } from "@/lib/its-a-date";

/**
 * "Join the beta" (or "Get it on the App Store" once ITS_A_DATE_LIVE flips). Server-rendered; the click is
 * tracked by the studio AnalyticsBridge through the data-analytics marker, labelled with the page name.
 */
export function ItsADateCtaButton({ page, className = "" }: { page: string; className?: string }) {
  const cta = itsADateCta(page);
  const external = cta.target !== "email";
  return (
    <a
      className={`iad-cta ${className}`.trim()}
      href={cta.href}
      data-analytics={cta.event}
      data-analytics-label={`its-a-date:${page}:${cta.target}`}
      {...(external ? { rel: "noopener" } : {})}
    >
      {cta.label}
    </a>
  );
}

/** The closing band every It's a Date page ends with. */
export function ItsADateCtaBand({ page, title = "Your wingman for real dates." }: { page: string; title?: string }) {
  const cta = itsADateCta(page);
  return (
    <section className="iad-band" aria-labelledby={`iad-band-${page}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="iad-band__icon" src="/its-a-date/icon.png" width={72} height={72} alt="" />
      <h2 className="iad-band__title" id={`iad-band-${page}`}>{title}</h2>
      <p className="iad-band__line">
        {cta.target === "app-store" ? "Free on iPhone. Plans for two, picked for your town." : "It’s a Date is in beta on iPhone. Android is coming."}
      </p>
      <ItsADateCtaButton page={page} className="iad-cta--big" />
    </section>
  );
}
