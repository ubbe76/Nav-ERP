import { MANUAL_CHAPTERS } from "../../../lib/manual";
import { MobileList, MobileRow, MobileScreen } from "../../../components/mobile/MobileScreen";
import styles from "../../../components/mobile/Mobile.module.css";

const GROUP_ORDER = ["Komma igång", "Register", "Flöden", "System"] as const;

// Hjälp in the mobile part: the manual's chapters, in the desktop hub's
// groups (the desktop page opened Nav's whole frame on the phone).
export default function MobileHelpPage() {
  return (
    <MobileScreen title="Hjälp" subtitle="Användarmanual" back="/mobil">
      {GROUP_ORDER.map((group) => {
        const chapters = MANUAL_CHAPTERS.filter((c) => c.group === group);
        if (chapters.length === 0) return null;
        return (
          <section key={group} className={styles.section}>
            <h2 className={styles.sectionTitle}>{group}</h2>
            <MobileList label={group}>
              {chapters.map((c) => (
                <MobileRow key={c.slug} href={`/mobil/hjalp/${c.slug}`} title={c.title} sub={c.description} />
              ))}
            </MobileList>
          </section>
        );
      })}
    </MobileScreen>
  );
}
