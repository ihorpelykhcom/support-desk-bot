import type { D1Database } from '@cloudflare/workers-types';
import type {
  HandledBy,
  TelegramUserLike,
  TicketPriority,
  TicketRow,
  TicketStatus,
  TicketWithUser,
  UserTicketSummary,
} from '../../shared/types.ts';
import { createTicketMessageRepository } from './message-repository.ts';
import { createTicketSettingsRepository } from './settings-repository.ts';

export type { AddMessageInput } from './message-repository.ts';

export interface CreateTicketOptions {
  status?: TicketStatus;
  handledBy?: HandledBy;
  category?: string | null;
}

export function createTicketRepository(db: D1Database) {
  const settingsRepo = createTicketSettingsRepository(db);
  const messageRepo = createTicketMessageRepository(db);

  return {
    ...settingsRepo,
    ...messageRepo,

    async saveUser(user: TelegramUserLike): Promise<void> {
      await db
        .prepare(`INSERT INTO support_users(telegram_id, username, first_name, updated_at)
          VALUES (?, ?, ?, unixepoch())
          ON CONFLICT(telegram_id) DO UPDATE SET
            username = excluded.username,
            first_name = excluded.first_name,
            updated_at = unixepoch()`)
        .bind(String(user.id), user.username ?? null, user.first_name ?? null)
        .run();
    },

    async findOpenForUser(telegramId: number | string): Promise<TicketRow | null> {
      return db
        .prepare(`SELECT * FROM support_tickets
          WHERE telegram_id = ? AND status != 'closed'
          ORDER BY id DESC LIMIT 1`)
        .bind(String(telegramId))
        .first<TicketRow>();
    },

    async findById(ticketId: number): Promise<TicketWithUser | null> {
      return db
        .prepare(`SELECT t.*, u.username, u.first_name
          FROM support_tickets t
          LEFT JOIN support_users u ON u.telegram_id = t.telegram_id
          WHERE t.id = ?`)
        .bind(ticketId)
        .first<TicketWithUser>();
    },

    async listForUser(telegramId: number | string, limit = 8): Promise<UserTicketSummary[]> {
      const { results } = await db
        .prepare(`SELECT id, status, handled_by, category, ai_summary, rating, created_at, closed_at
          FROM support_tickets WHERE telegram_id = ? ORDER BY id DESC LIMIT ?`)
        .bind(String(telegramId), limit)
        .all<UserTicketSummary>();
      return results;
    },

    async create(
      telegramId: number | string,
      { status = 'ai_active', handledBy = 'ai', category = null }: CreateTicketOptions = {},
    ): Promise<TicketWithUser> {
      const result = await db
        .prepare(`INSERT INTO support_tickets(telegram_id, status, handled_by, category, last_message_at)
          VALUES (?, ?, ?, ?, unixepoch())`)
        .bind(String(telegramId), status, handledBy, category)
        .run();
      const created = await this.findById(result.meta.last_row_id);
      if (!created) throw new Error('Failed to load created ticket');
      return created;
    },

    async recordAiTurn(
      ticketId: number,
      { category, summary }: { category: string | null; summary: string | null },
    ): Promise<void> {
      await db
        .prepare(`UPDATE support_tickets
          SET ai_turns = ai_turns + 1,
              category = COALESCE(?, category),
              ai_summary = COALESCE(?, ai_summary)
          WHERE id = ?`)
        .bind(category ?? null, summary ?? null, ticketId)
        .run();
    },

    async escalateToOperator(
      ticketId: number,
      { summary = null, category = null }: { summary?: string | null; category?: string | null } = {},
    ): Promise<void> {
      await db
        .prepare(`UPDATE support_tickets
          SET status = 'waiting_operator',
              handled_by = 'operator',
              ai_summary = COALESCE(?, ai_summary),
              category = COALESCE(?, category),
              last_message_at = unixepoch()
          WHERE id = ? AND status != 'closed'`)
        .bind(summary, category, ticketId)
        .run();
    },

    async assignOperator(ticketId: number, operatorId: number | string): Promise<void> {
      await db
        .prepare(`UPDATE support_tickets
          SET status = 'in_progress',
              handled_by = 'operator',
              assigned_operator_id = ?
          WHERE id = ? AND status != 'closed'`)
        .bind(String(operatorId), ticketId)
        .run();
    },

    async markFirstOperatorReply(ticketId: number): Promise<void> {
      await db
        .prepare(`UPDATE support_tickets
          SET first_operator_reply_at = COALESCE(first_operator_reply_at, unixepoch())
          WHERE id = ?`)
        .bind(ticketId)
        .run();
    },

    async returnToAi(ticketId: number): Promise<void> {
      await db
        .prepare(`UPDATE support_tickets
          SET status = 'ai_active',
              handled_by = 'ai',
              assigned_operator_id = NULL
          WHERE id = ? AND status != 'closed'`)
        .bind(ticketId)
        .run();
    },

    async setPriority(ticketId: number, priority: TicketPriority): Promise<boolean> {
      const result = await db
        .prepare('UPDATE support_tickets SET priority = ? WHERE id = ?')
        .bind(priority, ticketId)
        .run();
      return Boolean(result.meta.changes);
    },

    async setTags(ticketId: number, tags: string): Promise<boolean> {
      const result = await db
        .prepare('UPDATE support_tickets SET tags = ? WHERE id = ?')
        .bind(tags.slice(0, 200), ticketId)
        .run();
      return Boolean(result.meta.changes);
    },

    async close(ticketId: number): Promise<boolean> {
      const result = await db
        .prepare(`UPDATE support_tickets
          SET status = 'closed', closed_at = unixepoch()
          WHERE id = ? AND status != 'closed'`)
        .bind(ticketId)
        .run();
      return Boolean(result.meta.changes);
    },

    async rate(ticketId: number, telegramId: number | string, rating: number): Promise<boolean> {
      const result = await db
        .prepare(`UPDATE support_tickets SET rating = ?
          WHERE id = ? AND telegram_id = ? AND status = 'closed' AND rating IS NULL`)
        .bind(rating, ticketId, String(telegramId))
        .run();
      return Boolean(result.meta.changes);
    },
  };
}

export type TicketRepository = ReturnType<typeof createTicketRepository>;
