import { withLiveListings } from "@/lib/app-store";
import { shippedProducts } from "@/lib/products";
import { appStoreReach } from "@/lib/proof";

/** Dated numbers a stranger can weigh. The rating comes live from Apple and hides if it can't be read. */
export default async function ProofBlock() {
  const rated = (await withLiveListings(shippedProducts)).find((product) => product.slug === "trendi")?.appStore?.rating;
  const facts = [
    [String(shippedProducts.length), "apps shipped"],
    [String(appStoreReach.downloads), "downloads"],
    [String(appStoreReach.countries), "countries"],
    ...(rated ? [[rated.split(" · ")[0], `Trendi, ${rated.split(" · ")[1].replace(" on the App Store", "")}`]] : []),
  ];
  return (
    <div className="proof">
      <dl>
        {facts.map(([value, label]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
      </dl>
      <p>My own apps only. Apple sales reports, {appStoreReach.from} to {appStoreReach.through}.</p>
    </div>
  );
}
