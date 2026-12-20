import type { D1Database } from '@cloudflare/workers-types';
import type { MediaType, MessageRow, SenderRole } from '../../shared/types.ts';

export interface AddMessageInput {
  senderRole: SenderRole;
  senderId?: number | string | null;
  text?: string;
  mediaType?: MediaType;
  fileId?: string | null;
}

export function createTicketMessageRepository(db: D1Database) {
  return {
    async addMessage(
      ticketId: number,
      { senderRole, senderId = null, text = '', mediaType = null, fileId = null }: AddMessageInput,
    ): Promise<void> {
      await db.batch([
        db.prepare(`INSERT INTO support_messages(ticket_id, sender_role, sender_id, text, media_type, file_id)
          VALUES (?, ?, ?, ?, ?, ?)`)
          .bind(ticketId, senderRole, senderId ? String(senderId) : null, text, mediaType, fileId),
        db.prepare(`UPDATE support_tickets
          SET last_message_at = unixepoch(), reminder_sent_at = NULL
          WHERE id = ?`).bind(ticketId),
      ]);
    },

    async listRecentMessages(ticketId: number, limit = 10): Promise<MessageRow[]> {
      const { results } = await db
        .prepare(`SELECT id, sender_role, sender_id, text, media_type, file_id, created_at
          FROM support_messages WHERE ticket_id = ? ORDER BY id DESC LIMIT ?`)
        .bind(ticketId, limit)
        .all<MessageRow>();
      return results.reverse();
    },

    async countRecentClientMessages(telegramId: number | string, sinceEpoch: number): Promise<number> {
      const row = await db
        .prepare(`SELECT COUNT(*) AS count FROM support_messages
          WHERE sender_role = 'client' AND sender_id = ? AND created_at >= ?`)
        .bind(String(telegramId), sinceEpoch)
        .first<{ count: number }>();
      return row?.count ?? 0;
    },
  };
}
