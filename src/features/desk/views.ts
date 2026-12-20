import { InlineKeyboard } from 'grammy';
import type { Context } from 'grammy';
import { escapeHtml, TELEGRAM_MESSAGE_LIMIT, truncatePlainText } from '../../shared/html.ts';
import { safeEditOrReply } from '../../shared/telegram.ts';
import { formatDateTime, nowSeconds } from '../../shared/time.ts';
import type {
  AppConfig,
  SenderRole,
  SupportMode,
  TicketListFilter,
  TicketPriority,
  TicketStatus,
} from '../../shared/types.ts';
import { deliverOperatorMessageToClient, mainDeskKeyboard } from './delivery.ts';
import { SLA_OVERDUE_SECONDS } from './repository.ts';
import type { DeskService } from './service.ts';

export { deliverOperatorMessageToClient, mainDeskKeyboard };

const PAGE_SIZE = 8;

const STATUS_LABELS: Readonly<Record<TicketStatus, string>> = Object.freeze({
  ai_active: '🤖 ШІ', waiting_operator: '🚨 Очікує', in_progress: '👨‍💻 В роботі', closed: '✅ Закрито',
});
const PRIORITY_BADGE: Readonly<Record<TicketPriority, string>> = Object.freeze({
  urgent: '🔴 URGENT', normal: '🟡', low: '🟢 low',
});
const MODE_LABELS: Readonly<Record<SupportMode, string>> = Object.freeze({
  hybrid: '🤖 + 👨‍💻 Гібрид (ШІ + Оператор)', ai_only: '🤖 Тільки ШІ', operator_only: '👨‍💻 Тільки Оператор',
});

export function createDeskViews(deskService: DeskService, config: AppConfig) {
  return {
    async renderOverview(ctx: Context, edit = false): Promise<void> {
      if (!ctx.from) return;
      const [stats, mode, session] = await Promise.all([
        deskService.getAnalytics(),
        deskService.getSupportMode(),
        deskService.getSession(ctx.from.id),
      ]);

      const csatLines = stats.operatorCsat.map(
        (row) => `  • <code>${escapeHtml(row.operatorId)}</code>: <b>${row.avgRating}/5</b> (${row.ratingCount})`,
      );
      const slaAlert = stats.overdueWaiting > 0 ? ` · ⚠️ SLA >30 хв: <b>${stats.overdueWaiting}</b>` : '';

      const lines = [
        `🛠 <b>Панель підтримки · ${escapeHtml(config.serviceName)}</b>`,
        `Режим: <b>${MODE_LABELS[mode] || mode}</b>`,
        session?.active_ticket_id ? `🟢 Активний чат оператора: <b>тікет #${session.active_ticket_id}</b>` : '',
        '',
        `🎫 Всього звернень: <b>${stats.totalTickets}</b>`,
        `🚨 Очікують: <b>${stats.waitingOperator}</b>${slaAlert} · 👨‍💻 В роботі: <b>${stats.inProgress}</b> · 🤖 У ШІ: <b>${stats.aiActive}</b>`,
        `🤖 AI Deflection Rate: <b>${stats.aiDeflectionRate !== null ? `${stats.aiDeflectionRate}%` : '—'}</b>`,
        `⭐ Середній CSAT: <b>${stats.avgRating !== null ? `${stats.avgRating}/5 (${stats.ratingCount})` : '—'}</b>`,
        ...(csatLines.length ? ['👥 CSAT операторів:', ...csatLines] : []),
        `⏱ Середній час відповіді оператора: <b>${stats.avgFrtMinutes !== null ? `${stats.avgFrtMinutes} хв` : '—'}</b>`,
        `📚 Активних статей у базі знань: <b>${stats.activeKbArticles}</b>`,
        '',
        '<i>Команди:</i> <code>/find &lt;id|@user|текст&gt;</code> · <code>/tag &lt;id&gt; тег1,тег2</code>',
      ].filter((line, idx, arr) => line !== '' || arr[idx - 1] !== '');

      const keyboard = mainDeskKeyboard();
      if (session?.active_ticket_id) {
        keyboard.row().text(`⏸ Вийти з чату #${session.active_ticket_id}`, 'desk:leave');
      }

      await safeEditOrReply(ctx, lines.join('\n'), { parse_mode: 'HTML', reply_markup: keyboard }, { edit });
    },

    async renderTicketList(ctx: Context, filter: TicketListFilter = 'open', page = 0, edit = true): Promise<void> {
      const { total, page: safePage, items } = await deskService.listTicketsPage(filter, page, PAGE_SIZE);
      const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
      const now = nowSeconds();

      const titles: Record<TicketListFilter, string> = {
        waiting: '🚨 Очікують оператора',
        open: '📂 Відкриті звернення',
        closed: '✅ Закриті звернення',
      };
      const lines = items.map((t) => {
        const user = t.username ? `@${escapeHtml(t.username)}` : `<code>${escapeHtml(t.telegram_id)}</code>`;
        const rating = t.rating ? ` · ${t.rating}⭐` : '';
        const overdue = t.status === 'waiting_operator' && now - t.last_message_at >= SLA_OVERDUE_SECONDS ? ' ⚠️ &gt;30хв' : '';
        const prio = t.priority !== 'normal' ? ` ${PRIORITY_BADGE[t.priority]}` : '';
        const tags = t.tags ? ` · <i>#${escapeHtml(truncatePlainText(t.tags, 40))}</i>` : '';
        const parts = [`<b>#${t.id}</b>${prio} · ${STATUS_LABELS[t.status] || t.status}${overdue}${rating} · ${user}${tags}`];
        if (t.ai_summary) parts.push(`📝 <i>${escapeHtml(truncatePlainText(t.ai_summary, 110))}</i>`);
        if (t.client_messages?.length) {
          parts.push(...t.client_messages.slice(-3).map((msg) => `• ${escapeHtml(truncatePlainText(msg, 120))}`));
        }
        return parts.join('\n');
      });

      const header = `<b>${titles[filter] || titles.open}</b> (${total}) · стор. ${safePage + 1}/${totalPages}\n\n`;
      let bodyText = '';
      for (const block of lines) {
        const next = bodyText ? `${bodyText}\n\n${block}` : block;
        if (header.length + next.length > TELEGRAM_MESSAGE_LIMIT - 20) break;
        bodyText = next;
      }
      const text = `${header}${bodyText || 'Список порожній.'}`;
      const keyboard = new InlineKeyboard();
      let cols = 0;
      for (const item of items) {
        keyboard.text(`${item.priority === 'urgent' ? '🔴' : ''}#${item.id}`, `desk:view:${item.id}:${filter}:${safePage}`);
        if (++cols % 4 === 0) keyboard.row();
      }
      if (cols % 4 !== 0) keyboard.row();
      if (totalPages > 1) {
        if (safePage > 0) keyboard.text('◀️ Назад', `desk:list:${filter}:${safePage - 1}`);
        if (safePage < totalPages - 1) keyboard.text('Далі ▶️', `desk:list:${filter}:${safePage + 1}`);
        keyboard.row();
      }
      keyboard.text('🔄 Оновити', `desk:list:${filter}:${safePage}`).text('← Панель', 'desk:overview');

      await safeEditOrReply(ctx, text, { parse_mode: 'HTML', reply_markup: keyboard }, { edit });
    },

    async renderTicketDetail(ctx: Context, ticketId: number, filter: TicketListFilter = 'open', page = 0, edit = true): Promise<void> {
      const details = await deskService.getTicketDetails(ticketId);
      if (!details) {
        await safeEditOrReply(ctx, 'Тікет не знайдено.', {
          reply_markup: new InlineKeyboard().text('← До списку', `desk:list:${filter}:${page}`),
        }, { edit });
        return;
      }

      const { ticket, messages, notes } = details;
      const userLabel = ticket.username ? `@${escapeHtml(ticket.username)}` : `<code>${escapeHtml(ticket.telegram_id)}</code>`;
      const roleIcon: Record<SenderRole, string> = { client: '👤', ai: '🤖', operator: '👨‍💻', system: '⚙️' };
      const transcript = messages.slice(-12).map((m) => {
        const content = m.text || `[${m.media_type || 'медіа'}]`;
        return `${roleIcon[m.sender_role] || '•'} ${escapeHtml(truncatePlainText(content, 160))}`;
      });
      const noteLines = notes.map((n) => `🔒 ${escapeHtml(truncatePlainText(n.text, 140))}`);

      const detailLines = [
        `📋 <b>Тікет #${ticket.id}</b> · ${STATUS_LABELS[ticket.status] || ticket.status} · ${PRIORITY_BADGE[ticket.priority]}`,
        `👤 Клієнт: ${userLabel}${ticket.first_name ? ` (${escapeHtml(ticket.first_name)})` : ''}`,
        `📅 Створено: ${escapeHtml(formatDateTime(ticket.created_at, config.timeZone))}`,
        ticket.category ? `🏷 Категорія: ${escapeHtml(ticket.category)}` : '',
        ticket.tags ? `🔖 Теги: ${escapeHtml(ticket.tags)}` : '',
        ticket.ai_summary ? `📝 AI-резюме: <i>${escapeHtml(truncatePlainText(ticket.ai_summary, 240))}</i>` : '',
        ticket.rating ? `⭐ Оцінка клієнта: ${ticket.rating}/5` : '',
        '',
        '<b>Останні повідомлення:</b>',
        ...(transcript.length ? transcript : ['Повідомлень ще немає.']),
        ...(noteLines.length ? ['', '<b>Приватні нотатки:</b>', ...noteLines] : []),
      ].filter((line, idx, arr) => line !== '' || arr[idx - 1] !== '');
      let text = '';
      for (const line of detailLines) {
        const next = text ? `${text}\n${line}` : line;
        if (next.length > TELEGRAM_MESSAGE_LIMIT) break;
        text = next;
      }

      const keyboard = new InlineKeyboard();
      if (ticket.status !== 'closed') {
        keyboard
          .text('✋ Взяти / Відповідати', `desk:claim:${ticket.id}`)
          .text('⚡ Шаблони', `desk:canned:${ticket.id}`).row()
          .text(`🚦 ${ticket.priority}`, `desk:prio:${ticket.id}:${filter}:${page}`)
          .text('🔒 Нотатка', `desk:note:${ticket.id}`).row()
          .text('🤖 Повернути на ШІ', `desk:to_ai:${ticket.id}`)
          .text('✅ Закрити', `desk:close:${ticket.id}`).row();
      } else {
        keyboard.text('📚 У базу знань', `desk:kb_from_ticket:${ticket.id}`).row();
      }
      keyboard.text('← До списку', `desk:list:${filter}:${page}`).text('🏠 Панель', 'desk:overview');

      await safeEditOrReply(ctx, text, { parse_mode: 'HTML', reply_markup: keyboard }, { edit });
    },

    async renderKb(ctx: Context, edit = true): Promise<void> {
      const articles = await deskService.listAllKb();
      const lines = articles.map((a) => `${a.active ? '🟢' : '⚪️'} #${a.id} · <b>${escapeHtml(a.title)}</b> (${escapeHtml(a.category)})`);
      const text = `📚 <b>База знань</b> (натисніть, щоб увімкнути/вимкнути)\n\n${lines.length ? lines.join('\n') : 'Статей ще немає.'}`;
      const keyboard = new InlineKeyboard();
      for (const a of articles) keyboard.text(`${a.active ? '🟢' : '⚪️'} ${truncatePlainText(a.title, 42)}`, `desk:kb_toggle:${a.id}`).row();
      keyboard.text('➕ Додати статтю', 'desk:kb_add').text('← Панель', 'desk:overview');
      await safeEditOrReply(ctx, text, { parse_mode: 'HTML', reply_markup: keyboard }, { edit });
    },

    async renderModeSelector(ctx: Context, edit = true): Promise<void> {
      const current = await deskService.getSupportMode();
      const text = `⚙️ <b>Режим роботи підтримки</b>\n\nПоточний режим: <b>${MODE_LABELS[current] || current}</b>\n\nОберіть новий режим:`;
      const keyboard = new InlineKeyboard()
        .text(`${current === 'hybrid' ? '✅ ' : ''}🤖 + 👨‍💻 Гібрид`, 'desk:set_mode:hybrid').row()
        .text(`${current === 'ai_only' ? '✅ ' : ''}🤖 Тільки ШІ`, 'desk:set_mode:ai_only').row()
        .text(`${current === 'operator_only' ? '✅ ' : ''}👨‍💻 Тільки Оператор`, 'desk:set_mode:operator_only').row()
        .text('← Панель', 'desk:overview');
      await safeEditOrReply(ctx, text, { parse_mode: 'HTML', reply_markup: keyboard }, { edit });
    },
  };
}

export type DeskViews = ReturnType<typeof createDeskViews>;
