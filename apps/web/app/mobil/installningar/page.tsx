import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "../../../lib/api";
import { ThemeToggle } from "../../../components/ThemeToggle";
import { PasswordForm } from "../../../components/settings/PasswordForm";
import { MobileScreen } from "../../../components/mobile/MobileScreen";
import styles from "../../../components/mobile/Mobile.module.css";
import own from "../../../components/mobile/help/MobileHelp.module.css";

// Mina inställningar in the mobile part (the user, 2026-12-06: the desktop
// page opened Nav's whole frame on the phone). What matters on a phone:
// Tema and Byt lösenord — the same components as the desktop page, so the
// two can't differ. Täthet, Flikar, Namn under ikonerna and Favoriter are
// the desktop frame's; e-postmallar and signaturen are written there.
export default async function MobileSettingsPage() {
  const cookieHeader = (await headers()).get("cookie") ?? undefined;
  const user = await getCurrentUser(cookieHeader);
  if (!user) redirect("/login");

  return (
    <MobileScreen title="Mina inställningar" subtitle={`${user.name} · ${user.email}`} back="/mobil">
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Tema</h2>
        <div className={own.theme}>
          <ThemeToggle />
        </div>
      </section>
      <section className={styles.card}>
        <h2 className={styles.cardTitle}>Byt lösenord</h2>
        <div className={own.form}>
          <PasswordForm />
        </div>
      </section>
      <p className={styles.muted}>E-postmallar och e-postsignatur ändrar du under Mina inställningar på datorn.</p>
    </MobileScreen>
  );
}
