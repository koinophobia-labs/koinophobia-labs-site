import Link from "next/link";
import { NAMARU_PATH } from "@/lib/namaru";

/** The second Namaru book, shown wherever the first one is. */
export default function VolTwo() {
  return (
    <Link className="dv__vol2" href={`${NAMARU_PATH}#vol-2`} data-analytics="book_click" data-analytics-label="namaru_vol2">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/namaru/vol2-cover.webp" alt="Namaru Masakame, Vol. 2 cover" width={900} height={1350} loading="lazy" decoding="async" />
      <span>
        <b>Vol. 2 is out</b>
        <span>Chapters 11 to 20</span>
      </span>
    </Link>
  );
}
