import type { D1Database } from '@cloudflare/workers-types';
import { nowSeconds } from '../../shared/time.ts';
import type { SupportMode, TicketIdAndUser } from '../../shared/types.ts';

export function createTicketSettingsRepository(db: D1Database) {
  return {
    async getSupportMode(): Promise<SupportMode> {
      const row = await db
        .prepare("SELECT value FROM support_settings WHERE key = 'support_mode'")
        .first<{ value: SupportMode }>();
      return row?.value || 'hybrid';
    },

    async setSupportMode(mode: SupportMode): Promise<void> {
      await db
        .prepare(`INSERT INTO support_settings(key, value, updated_at) VALUES ('support_mode', ?, unixepoch())
          ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = unixepoch()`)
        .bind(mode)
        .run();
    },

    async listTicketsNeedingReminder(reminderCutoff: number, closeCutoff: number): Promise<TicketIdAndUser[]> {
      const { results } = await db
        .prepare(`SELECT id, telegram_id FROM support_tickets
          WHERE status IN ('ai_active','in_progress')
            AND reminder_sent_at IS NULL
            AND last_message_at <= ? AND last_message_at > ?
          LIMIT 50`)
        .bind(reminderCutoff, closeCutoff)
        .all<TicketIdAndUser>();
      return results;
    },

    async claimReminder(ticketId: number): Promise<boolean> {
      const result = await db
        .prepare('UPDATE support_tickets SET reminder_sent_at = ? WHERE id = ? AND reminder_sent_at IS NULL')
        .bind(nowSeconds(), ticketId)
        .run();
      return Boolean(result.meta.changes);
    },

    async clearReminderSent(ticketId: number): Promise<void> {
      await db
        .prepare('UPDATE support_tickets SET reminder_sent_at = NULL WHERE id = ?')
        .bind(ticketId)
        .run();
    },

    async markReminderSent(ticketId: number): Promise<void> {
      await db
        .prepare('UPDATE support_tickets SET reminder_sent_at = ? WHERE id = ?')
        .bind(nowSeconds(), ticketId)
        .run();
    },

    async listTicketsToAutoClose(closeCutoff: number): Promise<TicketIdAndUser[]> {
      const { results } = await db
        .prepare(`SELECT id, telegram_id FROM support_tickets
          WHERE status IN ('ai_active','in_progress')
            AND last_message_at <= ?
          LIMIT 50`)
        .bind(closeCutoff)
        .all<TicketIdAndUser>();
      return results;
    },
  };
}
