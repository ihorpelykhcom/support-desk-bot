import type { Context } from 'grammy';
import { escapeHtml, safeHtmlChunk, TELEGRAM_MESSAGE_LIMIT, truncatePlainText } from '../../shared/html.ts';
import { sendMediaOrText } from '../../shared/media.ts';
import { notifyAdmins } from '../../shared/notifications.ts';
import type { AppConfig, MediaType, TicketWithUser, WaitUntilFn } from '../../shared/types.ts';
import { aiReplyKeyboard, mainMenuKeyboard, operatorAlertKeyboard } from './keyboards.ts';
import type { SupportService } from './service.ts';

export interface IncomingClientMessagePayload {
  text?: string;
  mediaType?: MediaType;
  fileId?: string | null;
  imageDataUrl?: string | null;
}

export interface ClientProcessorDeps {
  supportService: SupportService;
  config: AppConfig;
  waitUntil?: WaitUntilFn;
}

export function createClientMessageProcessor({ supportService, config, waitUntil }: ClientProcessorDeps) {
  function workHoursNote(withinWorkHours: boolean): string {
    if (withinWorkHours) return 'Оператор приєднається найближчим часом.';
    return `Зараз поза робочими годинами операторів (${String(config.workHoursStart).padStart(2, '0')}:00–${String(config.workHoursEnd).padStart(2, '0')}:00), але ваше звернення вже в черзі — відповімо першими зранку.`;
  }

  function alertOperatorsForTicket(ctx: Context, ticket: TicketWithUser, reasonText: string): Promise<void> {
    const userLabel = ticket.username ? `@${escapeHtml(ticket.username)}` : `<code>${escapeHtml(ticket.telegram_id)}</code>`;
    const text = [
      `🚨 <b>Звернення #${ticket.id} потребує оператора</b>`,
      `👤 Клієнт: ${userLabel}${ticket.first_name ? ` (${escapeHtml(ticket.first_name)})` : ''}`,
      ticket.category ? `🏷 Категорія: ${escapeHtml(truncatePlainText(ticket.category, 80))}` : '',
      ticket.ai_summary ? `📝 Резюме: ${escapeHtml(truncatePlainText(ticket.ai_summary, 300))}` : '',
      reasonText ? `💬 Повідомлення: ${escapeHtml(truncatePlainText(reasonText, 300))}` : '',
    ].filter(Boolean).join('\n');

    return notifyAdmins(ctx.api, config.adminIds, text, {
      waitUntil,
      parseMode: 'HTML',
      replyMarkup: operatorAlertKeyboard(ticket.id),
    });
  }

  async function replyChunkedHtml(
    ctx: Context,
    prefixHtml: string,
    rawBody: string,
    suffixHtml: string,
    replyMarkup?: ReturnType<typeof aiReplyKeyboard> | ReturnType<typeof mainMenuKeyboard>,
  ): Promise<void> {
    const reserve = prefixHtml.length + (suffixHtml ? suffixHtml.length : 0) + 16;
    const chunks = safeHtmlChunk(rawBody, Math.max(200, TELEGRAM_MESSAGE_LIMIT - reserve));
    if (!chunks.length) {
      await ctx.reply(`${prefixHtml}${suffixHtml}`, { parse_mode: 'HTML', reply_markup: replyMarkup });
      return;
    }
    for (let i = 0; i < chunks.length; i += 1) {
      const isFirst = i === 0;
      const isLast = i === chunks.length - 1;
      const body = `${isFirst ? prefixHtml : ''}${chunks[i]}${isLast ? suffixHtml : ''}`;
      await ctx.reply(body, {
        parse_mode: 'HTML',
        ...(isLast && replyMarkup ? { reply_markup: replyMarkup } : {}),
      });
    }
  }

  async function processIncomingClientMessage(
    ctx: Context,
    { text = '', mediaType = null, fileId = null, imageDataUrl = null }: IncomingClientMessagePayload,
  ): Promise<void> {
    if (!ctx.from) return;

    const result = await supportService.handleClientMessage({
      user: ctx.from,
      text,
      mediaType,
      fileId,
      imageDataUrl,
      onBeforeAiCall: async () => {
        await ctx.replyWithChatAction('typing').catch(() => {});
      },
    });

    if (result.kind === 'rate_limited') {
      await ctx.reply('⏳ Ви надсилаєте повідомлення занадто швидко. Зачекайте, будь ласка, хвилину.');
      return;
    }

    if (result.kind === 'forward_to_operator') {
      const prefix = `💬 <b>Клієнт (тікет #${result.ticket.id}):</b>`;
      try {
        await sendMediaOrText(ctx.api, result.operatorId, prefix, { text, mediaType, fileId });
      } catch (error) {
        console.error(JSON.stringify({ event: 'forward_to_operator_failed', ticketId: result.ticket.id, error: String(error) }));
      }
      return;
    }

    if (result.kind === 'waiting_operator') {
      if (result.isNewTicket) {
        await ctx.reply(
          `🎫 Створено звернення <b>#${result.ticket.id}</b>.\n${workHoursNote(result.withinWorkHours)}`,
          { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() },
        );
        await alertOperatorsForTicket(ctx, result.ticket, text || `[${mediaType}]`);
      } else {
        await ctx.reply(`✅ Додано до звернення <b>#${result.ticket.id}</b>. Очікуйте відповіді оператора.`, {
          parse_mode: 'HTML',
        });
        const userLabel = result.ticket.username
          ? `@${escapeHtml(result.ticket.username)}`
          : `<code>${escapeHtml(result.ticket.telegram_id)}</code>`;
        const preview = escapeHtml(truncatePlainText(text || `[${mediaType}]`, 400));
        await notifyAdmins(
          ctx.api,
          config.adminIds,
          `💬 <b>Доповнення до звернення #${result.ticket.id}</b> (${userLabel}):\n${preview}`,
          { waitUntil, parseMode: 'HTML', replyMarkup: operatorAlertKeyboard(result.ticket.id) },
        );
      }
      return;
    }

    if (result.kind === 'ai_unavailable') {
      await ctx.reply('Вибачте, ШІ-асистент тимчасово недоступний. Спробуйте повторити запит через хвилину.');
      return;
    }

    if (result.kind === 'ai_escalated') {
      const suffix = `\n\n👨‍💻 <b>Звернення #${result.ticket.id} передано оператору.</b>\n${workHoursNote(result.withinWorkHours)}`;
      await replyChunkedHtml(ctx, '🤖 ', result.answer, suffix, mainMenuKeyboard());
      await alertOperatorsForTicket(ctx, result.ticket, text);
      return;
    }

    await replyChunkedHtml(
      ctx,
      '🤖 ',
      result.answer,
      '',
      aiReplyKeyboard(result.ticket.id, { showOperatorButton: result.supportMode !== 'ai_only' }),
    );
  }

  return { workHoursNote, alertOperatorsForTicket, processIncomingClientMessage };
}
