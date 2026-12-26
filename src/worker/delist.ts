import { clearMemo } from "./routes/public";
import { now } from "./util";

/** Off the site at once: no new claims, running claims end, and synchronisation stops. */
export async function delist(db: D1Database, projectId: number, by: "maintainer" | "admin", note: string | null = null) {
  const t = now();
  await db.batch([
    db.prepare("UPDATE projects SET status = 'suspended', removed_at = COALESCE(?, removed_at), review_note = ? WHERE id = ?")
      .bind(by === "maintainer" ? t : null, note, projectId),
    db.prepare("UPDATE claims SET expires_at = ?1 WHERE project_id = ?2 AND expires_at > ?1").bind(t, projectId),
    db.prepare("UPDATE tokens SET revoked_at = ?1 WHERE kind = 'sync' AND project_id = ?2 AND revoked_at IS NULL").bind(t, projectId),
  ]);
  clearMemo();
}
