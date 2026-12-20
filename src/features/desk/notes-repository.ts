import type { D1Database } from '@cloudflare/workers-types';
import type { DeskTicketListItem, InternalNoteRow } from '../../shared/types.ts';

export function createNotesAndSearchRepository(db: D1Database) {
  return {
    async addInternalNote(ticketId: number, operatorId: number | string, text: string): Promise<void> {
      await db
        .prepare('INSERT INTO support_internal_notes(ticket_id, operator_id, text) VALUES (?, ?, ?)')
        .bind(ticketId, String(operatorId), text.slice(0, 2000))
        .run();
    },

    async listInternalNotes(ticketId: number, limit = 10): Promise<InternalNoteRow[]> {
      const { results } = await db
        .prepare(`SELECT id, ticket_id, operator_id, text, created_at
          FROM support_internal_notes
          WHERE ticket_id = ?
          ORDER BY id DESC
          LIMIT ?`)
        .bind(ticketId, limit)
        .all<InternalNoteRow>();
      return results.reverse();
    },

    async searchTickets(rawQuery: string, limit = 10): Promise<DeskTicketListItem[]> {
      const trimmed = rawQuery.trim();
      if (!trimmed) return [];

      const numericId = Number(trimmed.replace(/^#/, ''));
      if (Number.isInteger(numericId) && numericId > 0) {
        const byId = await db
          .prepare(`SELECT t.id, t.telegram_id, u.username, u.first_name, t.status, t.priority, t.tags,
              t.handled_by, t.category, t.ai_summary, t.rating, t.last_message_at
            FROM support_tickets t
            LEFT JOIN support_users u ON u.telegram_id = t.telegram_id
            WHERE t.id = ?
            LIMIT 1`)
          .bind(numericId)
          .all<DeskTicketListItem>();
        if (byId.results.length) return byId.results;
      }

      const normalized = trimmed.replace(/^@/, '');
      const pattern = `%${normalized}%`;
      const { results } = await db
        .prepare(`SELECT DISTINCT t.id, t.telegram_id, u.username, u.first_name, t.status, t.priority, t.tags,
            t.handled_by, t.category, t.ai_summary, t.rating, t.last_message_at
          FROM support_tickets t
          LEFT JOIN support_users u ON u.telegram_id = t.telegram_id
          LEFT JOIN support_messages m ON m.ticket_id = t.id
          WHERE LOWER(COALESCE(u.username, '')) LIKE LOWER(?)
             OR LOWER(COALESCE(t.ai_summary, '')) LIKE LOWER(?)
             OR LOWER(COALESCE(t.category, '')) LIKE LOWER(?)
             OR LOWER(COALESCE(t.tags, '')) LIKE LOWER(?)
             OR LOWER(COALESCE(m.text, '')) LIKE LOWER(?)
          ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
                   t.last_message_at DESC
          LIMIT ?`)
        .bind(pattern, pattern, pattern, pattern, pattern, limit)
        .all<DeskTicketListItem>();
      return results;
    },
  };
}
