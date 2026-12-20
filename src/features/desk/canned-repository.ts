import type { D1Database } from '@cloudflare/workers-types';
import type { CannedReplyRow } from '../../shared/types.ts';

export interface CreateCannedReplyInput {
  label: string;
  text: string;
  code?: string | null;
}

export function createCannedRepository(db: D1Database) {
  return {
    async listActive(): Promise<CannedReplyRow[]> {
      const { results } = await db
        .prepare('SELECT id, code, label, text, active FROM support_canned_replies WHERE active = 1 ORDER BY id ASC')
        .all<CannedReplyRow>();
      return results;
    },

    async listAll(): Promise<CannedReplyRow[]> {
      const { results } = await db
        .prepare('SELECT id, code, label, text, active FROM support_canned_replies ORDER BY active DESC, id ASC')
        .all<CannedReplyRow>();
      return results;
    },

    async findById(id: number): Promise<CannedReplyRow | null> {
      return db
        .prepare('SELECT id, code, label, text, active FROM support_canned_replies WHERE id = ?')
        .bind(id)
        .first<CannedReplyRow>();
    },

    async create({ label, text, code = null }: CreateCannedReplyInput): Promise<number> {
      const result = await db
        .prepare('INSERT INTO support_canned_replies(code, label, text, active) VALUES (?, ?, ?, 1)')
        .bind(code, label.slice(0, 60), text.slice(0, 2000))
        .run();
      return result.meta.last_row_id;
    },

    async toggleActive(id: number): Promise<void> {
      await db
        .prepare(`UPDATE support_canned_replies
          SET active = CASE WHEN active = 1 THEN 0 ELSE 1 END, updated_at = unixepoch()
          WHERE id = ?`)
        .bind(id)
        .run();
    },

    async remove(id: number): Promise<boolean> {
      const result = await db
        .prepare('DELETE FROM support_canned_replies WHERE id = ?')
        .bind(id)
        .run();
      return Boolean(result.meta.changes);
    },
  };
}

export type CannedRepository = ReturnType<typeof createCannedRepository>;
