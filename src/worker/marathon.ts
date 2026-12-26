import { now } from "./util";

/**
 * Marathons move through their states by the clock. Nothing is scheduled: whoever
 * looks first after a boundary records it, and the hourly cron is the backstop.
 * Each statement matches no row once done, so repeat calls write nothing.
 */
export async function settle(db: D1Database) {
  const t = now();
  await db.batch([
    db
      .prepare(
        `UPDATE marathons SET winner_project_id = (
           SELECT v.project_id FROM marathon_votes v JOIN projects p ON p.id = v.project_id
           WHERE v.marathon_id = marathons.id AND p.status = 'approved' AND p.paused = 0 AND p.marathon_ready = 1
           GROUP BY v.project_id ORDER BY COUNT(*) DESC, MIN(v.voted_at), v.project_id LIMIT 1)
         WHERE winner_project_id IS NULL AND cancelled = 0 AND vote_closes_at <= ?1 AND ends_at > ?1
           AND EXISTS (SELECT 1 FROM marathon_votes v WHERE v.marathon_id = marathons.id)`,
      )
      .bind(t),
    db
      .prepare(
        `UPDATE marathons SET start_stats = (SELECT stats_json FROM projects WHERE id = winner_project_id)
         WHERE start_stats IS NULL AND winner_project_id IS NOT NULL AND cancelled = 0 AND starts_at <= ?1`,
      )
      .bind(t),
    db
      .prepare(
        `UPDATE marathons SET end_stats = (SELECT stats_json FROM projects WHERE id = winner_project_id)
         WHERE end_stats IS NULL AND winner_project_id IS NOT NULL AND cancelled = 0 AND ends_at <= ?1`,
      )
      .bind(t),
  ]);
}

/** The marathon running right now, if any. */
export function live(db: D1Database) {
  const t = now();
  return db
    .prepare(
      `SELECT m.id, m.ends_at, p.id AS project_id, p.slug FROM marathons m JOIN projects p ON p.id = m.winner_project_id
       WHERE m.cancelled = 0 AND m.starts_at <= ?1 AND m.ends_at > ?1 AND p.status = 'approved' AND p.paused = 0
       LIMIT 1`,
    )
    .bind(t)
    .first<{ id: number; ends_at: number; project_id: number; slug: string }>();
}
