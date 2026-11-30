import { and, eq, sql } from "drizzle-orm";
import { systemSettings, type Db } from "@navet/db";

// An e-mail box job's own state in system_settings — the lease, when it last
// ran, its last error and its last successful read. ONE implementation for
// the invoice inbox's box (invoice_scan_mail_*) and the order confirmations'
// (invoice_scan_oc_mail_*); the keys are the job's own, never written by the
// settings' update().

export interface MailJobKeys {
  lease: string;
  lastRun: string;
  lastError: string;
  lastSuccess: string;
}

export function mailJobState(db: Db, keys: MailJobKeys) {
  return {
    // The job's lease (atomic upsert): the new expiry, or null while another
    // run holds an unexpired one.
    async claim(now: Date, ttlMs: number): Promise<string | null> {
      const until = new Date(now.getTime() + ttlMs).toISOString();
      const rows = await db.execute(sql`
        INSERT INTO system_settings (key, value) VALUES (${keys.lease}, ${until})
        ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value
        WHERE system_settings.value = '' OR system_settings.value::timestamptz <= ${now.toISOString()}::timestamptz
        RETURNING key`);
      return rows.length > 0 ? until : null;
    },

    // Extends the run's lease to `next`, only while it is still `until` (ours):
    // the new value, or null when another run has taken over.
    async renew(until: string, next: Date): Promise<string | null> {
      const value = next.toISOString();
      const rows = await db
        .update(systemSettings)
        .set({ value })
        .where(and(eq(systemSettings.key, keys.lease), eq(systemSettings.value, until)))
        .returning({ key: systemSettings.key });
      return rows.length > 0 ? value : null;
    },

    // Owner-checked: only the run that wrote `until` releases.
    async release(until: string) {
      await db.delete(systemSettings).where(and(eq(systemSettings.key, keys.lease), eq(systemSettings.value, until)));
    },

    // After every run: when it ran, and its error as Swedish text (null = it
    // went through, which also stamps the last successful read).
    async stamp(at: Date, error: string | null) {
      const upsert = (key: string, value: string) =>
        db.insert(systemSettings).values({ key, value }).onConflictDoUpdate({ target: systemSettings.key, set: { value } });
      await upsert(keys.lastRun, at.toISOString());
      if (error === null) {
        await db.delete(systemSettings).where(eq(systemSettings.key, keys.lastError));
        await upsert(keys.lastSuccess, at.toISOString());
      } else {
        await upsert(keys.lastError, error);
      }
    },
  };
}

export type MailJobState = ReturnType<typeof mailJobState>;
