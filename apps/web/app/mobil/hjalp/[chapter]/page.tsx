import Link from "next/link";
import { notFound } from "next/navigation";
import { MANUAL_CHAPTERS, getChapter, loadChapterHtml } from "../../../../lib/manual";
import { mobileManualHtml } from "../../../../lib/mobile";
import { MobileScreen } from "../../../../components/mobile/MobileScreen";
import manual from "../../../hjalp/[chapter]/manual.module.css";
import own from "../../../../components/mobile/help/MobileHelp.module.css";

// One chapter of the manual in the mobile part: the desktop page's text
// (loadChapterHtml, the same rendering and anchors), its links to other
// chapters kept inside the mobile part.
export default async function MobileManualChapterPage(props: { params: Promise<{ chapter: string }> }) {
  const params = await props.params;
  const chapter = getChapter(params.chapter);
  if (!chapter) notFound();

  const html = mobileManualHtml(await loadChapterHtml(chapter));
  const index = MANUAL_CHAPTERS.findIndex((c) => c.slug === chapter.slug);
  const previous = MANUAL_CHAPTERS[index - 1];
  const next = MANUAL_CHAPTERS[index + 1];

  return (
    <MobileScreen title={chapter.title} subtitle="Hjälp" back="/mobil/hjalp">
      <article className={`${manual.article} ${own.article}`} dangerouslySetInnerHTML={{ __html: html }} />
      <nav className={own.pager}>
        {previous ? <Link href={`/mobil/hjalp/${previous.slug}`}>← {previous.title}</Link> : <span />}
        {next ? <Link href={`/mobil/hjalp/${next.slug}`}>{next.title} →</Link> : <span />}
      </nav>
    </MobileScreen>
  );
}
