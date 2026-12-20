import type { D1Database } from '@cloudflare/workers-types';
import type {
  DeskTicketListItem,
  MediaType,
  OperatorSessionRow,
  TicketListFilter,
  TicketPriority,
} from '../../shared/types.ts';
import { queryDeskAnalytics, SLA_OVERDUE_SECONDS } from './analytics-repository.ts';
import { createNotesAndSearchRepository } from './notes-repository.ts';

export { SLA_OVERDUE_SECONDS };

const PRIORITY_RANK: Readonly<Record<TicketPriority, number>> = { urgent: 0, normal: 1, low: 2 };
const STATUS_RANK: Readonly<Record<string, number>> = { waiting_operator: 0, in_progress: 1, ai_active: 2, closed: 3 };

export function sortDeskTickets<T extends { status: string; priority: TicketPriority; last_message_at: number }>(
  items: T[],
): T[] {
  return [...items].sort((a, b) => {
    const pDiff = (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1);
    if (pDiff !== 0) return pDiff;
    const sDiff = (STATUS_RANK[a.status] ?? 3) - (STATUS_RANK[b.status] ?? 3);
    if (sDiff !== 0) return sDiff;
    return b.last_message_at - a.last_message_at;
  });
}

interface CountRow { count: number; }
interface ClientMessagePreviewRow { ticket_id: number; text: string; media_type: MediaType; }

export interface SaveKbDraftInput {
  step: 'category' | 'title' | 'content';
  category?: string | null;
  title?: string | null;
  content?: string | null;
}

export function createDeskRepository(db: D1Database) {
  const notesAndSearch = createNotesAndSearchRepository(db);

  return {
    ...notesAndSearch,

    async getSession(operatorId: number | string): Promise<OperatorSessionRow | null> {
      return db
        .prepare('SELECT * FROM support_operator_sessions WHERE operator_telegram_id = ?')
        .bind(String(operatorId))
        .first<OperatorSessionRow>();
    },

    async setActiveTicket(operatorId: number | string, ticketId: number): Promise<void> {
      await db
        .prepare(`INSERT INTO support_operator_sessions(
            operator_telegram_id, active_ticket_id, kb_draft_step, kb_draft_category, kb_draft_title,
            kb_draft_content, note_ticket_id, canned_draft_step, canned_draft_label, updated_at
          ) VALUES (?, ?, NULL, NULL, NULL, NULL, NULL, NULL, NULL, unixepoch())
          ON CONFLICT(operator_telegram_id) DO UPDATE SET
            active_ticket_id = excluded.active_ticket_id,
            kb_draft_step = NULL, kb_draft_category = NULL, kb_draft_title = NULL, kb_draft_content = NULL,
            note_ticket_id = NULL, canned_draft_step = NULL, canned_draft_label = NULL, updated_at = unixepoch()`)
        .bind(String(operatorId), ticketId)
        .run();
    },

    async setNoteDraft(operatorId: number | string, ticketId: number): Promise<void> {
      await db
        .prepare(`INSERT INTO support_operator_sessions(
            operator_telegram_id, active_ticket_id, kb_draft_step, kb_draft_category, kb_draft_title,
            kb_draft_content, note_ticket_id, canned_draft_step, canned_draft_label, updated_at
          ) VALUES (?, NULL, NULL, NULL, NULL, NULL, ?, NULL, NULL, unixepoch())
          ON CONFLICT(operator_telegram_id) DO UPDATE SET
            active_ticket_id = NULL, kb_draft_step = NULL, kb_draft_category = NULL, kb_draft_title = NULL,
            kb_draft_content = NULL, note_ticket_id = excluded.note_ticket_id,
            canned_draft_step = NULL, canned_draft_label = NULL, updated_at = unixepoch()`)
        .bind(String(operatorId), ticketId)
        .run();
    },

    async saveCannedDraft(operatorId: number | string, step: 'label' | 'text', label: string | null = null): Promise<void> {
      const clearLabel = step === 'label';
      await db
        .prepare(`INSERT INTO support_operator_sessions(
            operator_telegram_id, active_ticket_id, kb_draft_step, kb_draft_category, kb_draft_title,
            kb_draft_content, note_ticket_id, canned_draft_step, canned_draft_label, updated_at
          ) VALUES (?, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?, unixepoch())
          ON CONFLICT(operator_telegram_id) DO UPDATE SET
            active_ticket_id = NULL, kb_draft_step = NULL, kb_draft_category = NULL, kb_draft_title = NULL,
            kb_draft_content = NULL, note_ticket_id = NULL,
            canned_draft_step = excluded.canned_draft_step,
            canned_draft_label = ${clearLabel ? 'excluded.canned_draft_label' : 'COALESCE(excluded.canned_draft_label, support_operator_sessions.canned_draft_label)'},
            updated_at = unixepoch()`)
        .bind(String(operatorId), step, label)
        .run();
    },

    async clearSession(operatorId: number | string): Promise<void> {
      await db
        .prepare('DELETE FROM support_operator_sessions WHERE operator_telegram_id = ?')
        .bind(String(operatorId))
        .run();
    },

    async clearActiveTicketForAll(ticketId: number): Promise<void> {
      await db
        .prepare('UPDATE support_operator_sessions SET active_ticket_id = NULL, updated_at = unixepoch() WHERE active_ticket_id = ?')
        .bind(ticketId)
        .run();
    },

    async saveKbDraft(operatorId: number | string, { step, category = null, title = null, content = null }: SaveKbDraftInput): Promise<void> {
      const resetAll = step === 'category';
      await db
        .prepare(`INSERT INTO support_operator_sessions(
            operator_telegram_id, active_ticket_id, kb_draft_step, kb_draft_category, kb_draft_title,
            kb_draft_content, note_ticket_id, canned_draft_step, canned_draft_label, updated_at
          ) VALUES (?, NULL, ?, ?, ?, ?, NULL, NULL, NULL, unixepoch())
          ON CONFLICT(operator_telegram_id) DO UPDATE SET
            active_ticket_id = NULL, note_ticket_id = NULL, canned_draft_step = NULL, canned_draft_label = NULL,
            kb_draft_step = excluded.kb_draft_step,
            kb_draft_category = ${resetAll ? 'excluded.kb_draft_category' : 'COALESCE(excluded.kb_draft_category, support_operator_sessions.kb_draft_category)'},
            kb_draft_title = ${resetAll ? 'excluded.kb_draft_title' : 'COALESCE(excluded.kb_draft_title, support_operator_sessions.kb_draft_title)'},
            kb_draft_content = ${resetAll ? 'excluded.kb_draft_content' : 'COALESCE(excluded.kb_draft_content, support_operator_sessions.kb_draft_content)'},
            updated_at = unixepoch()`)
        .bind(String(operatorId), step, category, title, content)
        .run();
    },

    async listTicketsPage(
      filter: TicketListFilter = 'open',
      page = 0,
      pageSize = 8,
    ): Promise<{ total: number; page: number; items: DeskTicketListItem[] }> {
      const whereClause = filter === 'waiting'
        ? "WHERE t.status = 'waiting_operator'"
        : filter === 'closed'
          ? "WHERE t.status = 'closed'"
          : "WHERE t.status != 'closed'";

      const countRow = await db.prepare(`SELECT COUNT(*) AS count FROM support_tickets t ${whereClause}`).first<CountRow>();
      const total = countRow?.count ?? 0;
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const safePage = Math.max(0, Math.min(Math.floor(page), totalPages - 1));
      const offset = safePage * pageSize;

      const { results: items } = await db
        .prepare(`SELECT t.id, t.telegram_id, u.username, u.first_name, t.status, t.priority, t.tags,
            t.handled_by, t.category, t.ai_summary, t.rating, t.last_message_at
          FROM support_tickets t
          LEFT JOIN support_users u ON u.telegram_id = t.telegram_id
          ${whereClause}
          ORDER BY CASE t.priority WHEN 'urgent' THEN 0 WHEN 'normal' THEN 1 ELSE 2 END,
                   CASE t.status WHEN 'waiting_operator' THEN 0 WHEN 'in_progress' THEN 1 WHEN 'ai_active' THEN 2 ELSE 3 END,
                   t.last_message_at DESC
          LIMIT ? OFFSET ?`)
        .bind(pageSize, offset)
        .all<DeskTicketListItem>();

      if (items.length) {
        const ids = items.map((item) => item.id);
        const placeholders = ids.map(() => '?').join(', ');
        const { results: msgs } = await db
          .prepare(`SELECT ticket_id, text, media_type FROM (
              SELECT ticket_id, id, text, media_type,
                     ROW_NUMBER() OVER (PARTITION BY ticket_id ORDER BY id DESC) AS rn
              FROM support_messages
              WHERE ticket_id IN (${placeholders}) AND sender_role = 'client'
            ) WHERE rn <= 3 ORDER BY id ASC`)
          .bind(...ids)
          .all<ClientMessagePreviewRow>();

        const byTicket = new Map<number, string[]>();
        for (const msg of msgs) {
          const list = byTicket.get(msg.ticket_id) ?? [];
          const label = msg.text || (msg.media_type ? `[${msg.media_type}]` : '');
          if (label) list.push(label);
          byTicket.set(msg.ticket_id, list);
        }
        for (const item of items) item.client_messages = byTicket.get(item.id) ?? [];
      }
      return { total, page: safePage, items };
    },

    getAnalytics: () => queryDeskAnalytics(db),
  };
}

export type DeskRepository = ReturnType<typeof createDeskRepository>;
