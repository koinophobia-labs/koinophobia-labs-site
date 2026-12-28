import type { Metadata } from "next";
import Dive from "@/components/dive/Dive";
import CourseList from "@/components/site/CourseList";
import Masthead from "@/components/site/Masthead";
import SiteFooter from "@/components/site/SiteFooter";
import Link from "next/link";
import { mangaCourse } from "@/lib/manga-course";
import { STUDIO_URL } from "@/lib/seo";
import "../learn.css";

export const metadata: Metadata = {
  title: `${mangaCourse.title} · Course`,
  description: `${mangaCourse.line} A course by Blake Jihad Taylor.`,
  alternates: { canonical: `${STUDIO_URL}/learn/manga` },
};

const covers = [
  { src: "/shinka/cover.webp", alt: "SHINKA, Volume 1 cover" },
  { src: "/shinka/vol2-cover.webp", alt: "SHINKA, Volume 2 cover" },
  { src: "/namaru/cover.webp", alt: "Namaru Masakame, Volume 1 cover" },
  { src: "/namaru/vol2-cover.webp", alt: "Namaru Masakame, Volume 2 cover" },
];

/* eslint-disable @next/next/no-img-element */
export default function MangaCoursePage() {
  return (
    <div className="site dv dv--tab mc">
      <Dive />
      <Masthead />
      <main className="shell page">
        <section className="mc-hero" aria-labelledby="course-title">
          <div>
            <p className="k"><b><Link href="/learn">Courses</Link></b> · not open yet</p>
            <h1 id="course-title">{mangaCourse.title}</h1>
            <p className="lede">{mangaCourse.line}</p>
            <p className="mc-end">8 lessons. You finish with your own 8-page manga.</p>
            <a className="btn btn--primary ai" href="#list">Tell me when it opens</a>
          </div>
          <img src="/course/page5-final.webp" alt="A finished page from SHINKA: Yuna bumps into Kim in the school hallway" width={1400} height={2100} />
        </section>

        <section className="mc-sec" aria-labelledby="real-title">
          <h2 id="real-title">One real page, start to finish</h2>
          <p className="mc-sub">This is page 5 of SHINKA, Volume 1.</p>
          <ol className="mc-steps">
            <li>
              <blockquote>“Kim, been looking for you all day. What’s up with you?”</blockquote>
              <h3>1. The words</h3><p>I write what they say first.</p>
            </li>
            <li>
              <div className="mc-sheet">
                <img src="/course/kim-sheet.webp" alt="Kim’s character sheet: front, side, back and faces" width={1600} height={1062} loading="lazy" />
                <img src="/course/lineup.webp" alt="The seven main characters side by side to show their heights" width={1600} height={905} loading="lazy" />
              </div>
              <h3>2. The sheets</h3><p>AI sees these every time Kim is on the page.</p>
            </li>
            <li>
              <img src="/course/page5-first.webp" alt="The first try at page 5, with every student in the same white uniform" width={1000} height={1500} loading="lazy" />
              <h3>3. The first try</h3><p>Wrong. Everybody in the hallway has the same uniform.</p>
            </li>
            <li>
              <img src="/course/page5-final.webp" alt="The finished page 5, with students in different school colors and name boxes" width={1400} height={2100} loading="lazy" />
              <h3>4. The fix</h3><p>Every school gets its color. Names go in.</p>
            </li>
          </ol>
        </section>

        <section className="mc-sec" aria-labelledby="lessons-title">
          <h2 id="lessons-title">What you’ll make</h2>
          <ol className="mc-lessons">
            {mangaCourse.lessons.map((lesson, index) => (
              <li key={lesson.name}><b aria-hidden="true">{index + 1}</b><div><h3>{lesson.name}</h3><p>{lesson.finish}</p></div></li>
            ))}
          </ol>
        </section>

        <section className="mc-sec mc-who" aria-labelledby="who-title">
          <div className="mc-covers">{covers.map((cover) => <img key={cover.src} src={cover.src} alt={cover.alt} loading="lazy" />)}</div>
          <div>
            <h2 id="who-title">I’ve done it four times</h2>
            <p>Two manga, two volumes each, all on Amazon. I wrote every word. This is how I made them.</p>
          </div>
        </section>

        <section className="mc-sec mc-join" id="list" aria-labelledby="list-title">
          <div>
            <h2 id="list-title">Want in?</h2>
            <p>Planned price: {mangaCourse.plannedPrice}, one time.</p>
            <ul>
              <li>You don’t need to know how to draw.</li>
              <li>You need a computer. AI drawing tools can cost extra.</li>
              <li>This teaches you to make a manga. It doesn’t promise sales.</li>
            </ul>
          </div>
          <CourseList only="manga" />
        </section>
        <SiteFooter />
      </main>
    </div>
  );
}
