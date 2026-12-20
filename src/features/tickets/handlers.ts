import type { Bot } from 'grammy';
import { escapeHtml } from '../../shared/html.ts';
import { extractMediaFromMessage } from '../../shared/media.ts';
import { ALL_MENU_LABELS, MENU_LABELS } from '../../shared/menu-labels.ts';
import { fetchTelegramPhotoAsDataUrl, safeAnswerCallback, safeEditOrReply } from '../../shared/telegram.ts';
import { formatDateTime } from '../../shared/time.ts';
import type { AppConfig, TicketStatus, WaitUntilFn } from '../../shared/types.ts';
import { registerFaqHandlers } from './faq-handlers.ts';
import { csatKeyboard, mainMenuKeyboard } from './keyboards.ts';
import { createClientMessageProcessor } from './message-processor.ts';
import type { SupportService } from './service.ts';

const TICKET_STATUS_LABELS: Readonly<Record<TicketStatus, string>> = Object.freeze({
  ai_active: '🤖 ШІ-асистент',
  waiting_operator: '⏳ Очікує оператора',
  in_progress: '👨‍💻 В роботі оператора',
  closed: '✅ Закрито',
});

export interface ClientHandlerDeps {
  supportService: SupportService;
  config: AppConfig;
  waitUntil?: WaitUntilFn;
}

export function registerClientHandlers(
  bot: Bot,
  { supportService, config, waitUntil }: ClientHandlerDeps,
): void {
  const { workHoursNote, alertOperatorsForTicket, processIncomingClientMessage } = createClientMessageProcessor({
    supportService,
    config,
    waitUntil,
  });

  bot.command('start', async (ctx) => {
    await ctx.reply(
      `👋 Вітаємо у службі підтримки <b>«${escapeHtml(config.serviceName)}»</b>!\n\n${escapeHtml(config.serviceDescription)}\n\nПросто напишіть своє питання текстом або надішліть скріншот — ШІ-асистент відповість миттєво.`,
      { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() },
    );
  });

  bot.hears(MENU_LABELS.ASK, async (ctx) => {
    await ctx.reply('💬 Опишіть ваше питання текстом або надішліть скріншот помилки — я допоможу розібратися.');
  });

  registerFaqHandlers(bot, supportService);

  bot.hears(MENU_LABELS.MY_TICKETS, async (ctx) => {
    if (!ctx.from) return;
    const tickets = await supportService.listUserTickets(ctx.from.id);
    if (!tickets.length) {
      await ctx.reply('У вас ще немає звернень. Напишіть будь-яке питання у чат, щоб почати.', {
        reply_markup: mainMenuKeyboard(),
      });
      return;
    }

    const lines = ['🎫 <b>Ваші останні звернення:</b>', ''];
    for (const t of tickets) {
      const status = TICKET_STATUS_LABELS[t.status] || t.status;
      const rating = t.rating ? ` · ${t.rating}⭐` : '';
      lines.push(
        `<b>#${t.id}</b> · ${status}${rating}`,
        `📅 ${escapeHtml(formatDateTime(t.created_at, config.timeZone))}${t.category ? ` · ${escapeHtml(t.category)}` : ''}`,
        t.ai_summary ? `<i>${escapeHtml(t.ai_summary)}</i>` : '',
        '',
      );
    }

    await ctx.reply(lines.filter((l, i, arr) => l !== '' || arr[i - 1] !== '').join('\n').trim(), {
      parse_mode: 'HTML',
      reply_markup: mainMenuKeyboard(),
    });
  });

  bot.hears(MENU_LABELS.OPERATOR, async (ctx) => {
    if (!ctx.from) return;
    const result = await supportService.escalateByClient(ctx.from);
    if (!result.ok) {
      await ctx.reply('Зараз підтримка працює виключно в режимі ШІ-асистента. Напишіть ваше питання у чат.');
      return;
    }
    if (result.alreadyAssigned) {
      await ctx.reply(`👨‍💻 Оператор вже працює над вашим зверненням <b>#${result.ticket.id}</b>. Просто пишіть сюди.`, {
        parse_mode: 'HTML',
      });
      return;
    }
    if (result.alreadyWaiting) {
      await ctx.reply(
        `⏳ Ваше звернення <b>#${result.ticket.id}</b> вже в черзі до оператора. Очікуйте відповіді.`,
        { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() },
      );
      return;
    }
    await ctx.reply(
      `👨‍💻 <b>Звернення #${result.ticket.id} передано оператору.</b>\n${workHoursNote(result.withinWorkHours)}`,
      { parse_mode: 'HTML', reply_markup: mainMenuKeyboard() },
    );
    await alertOperatorsForTicket(ctx, result.ticket, 'Клієнт натиснув «Покликати оператора».');
  });

  bot.callbackQuery(/^ticket:escalate:(\d+)$/, async (ctx) => {
    await safeAnswerCallback(ctx);
    const ticketId = Number(ctx.match[1]) || null;
    const result = await supportService.escalateByClient(ctx.from, ticketId);
    if (!result.ok) {
      await ctx.reply('Зараз підтримка працює виключно в режимі ШІ-асистента.');
      return;
    }
    if (result.alreadyAssigned) {
      await ctx.reply(`👨‍💻 Оператор вже підключений до звернення <b>#${result.ticket.id}</b>.`, { parse_mode: 'HTML' });
      return;
    }
    if (result.alreadyWaiting) {
      await ctx.reply(`⏳ Звернення <b>#${result.ticket.id}</b> вже очікує на оператора.`, { parse_mode: 'HTML' });
      return;
    }
    await ctx.reply(
      `👨‍💻 <b>Звернення #${result.ticket.id} передано оператору.</b>\n${workHoursNote(result.withinWorkHours)}`,
      { parse_mode: 'HTML' },
    );
    await alertOperatorsForTicket(ctx, result.ticket, 'Клієнт запросив оператора після відповіді ШІ.');
  });

  bot.callbackQuery(/^ticket:resolve:(\d+)$/, async (ctx) => {
    const ticketId = Number(ctx.match[1]);
    const result = await supportService.resolveByClient(ticketId, ctx.from.id);
    if (!result.ok) {
      await safeAnswerCallback(ctx, { text: 'Це звернення вже закрито.' });
      await ctx.reply('Це звернення вже закрито.');
      return;
    }
    await safeAnswerCallback(ctx, { text: 'Дякуємо! Звернення закрито ✅' });
    await ctx.reply(
      `✅ Звернення <b>#${ticketId}</b> закрито! Оцініть, будь ласка, якість підтримки:`,
      { parse_mode: 'HTML', reply_markup: csatKeyboard(ticketId) },
    );
  });

  bot.callbackQuery(/^ticket:rate:(\d+):([1-5])$/, async (ctx) => {
    const ticketId = Number(ctx.match[1]);
    const rating = Number(ctx.match[2]);
    const saved = await supportService.rateTicket(ticketId, ctx.from.id, rating);
    await safeAnswerCallback(ctx, { text: saved ? `Дякуємо за оцінку ${rating} ⭐!` : 'Оцінку вже збережено.' });
    if (saved) {
      await safeEditOrReply(ctx, `Дякуємо за вашу оцінку: <b>${'⭐'.repeat(rating)}</b>!`, { parse_mode: 'HTML' }, { edit: true });
    }
  });

  bot.on('message:photo', async (ctx) => {
    const { mediaType, fileId, caption } = extractMediaFromMessage(ctx.message);
    if (!fileId) return;
    const imageDataUrl = await fetchTelegramPhotoAsDataUrl(ctx.api, config.botToken, fileId).catch(() => null);
    if (!imageDataUrl) {
      await ctx.reply(
        '⚠️ Не вдалося завантажити фото (можливо, файл завеликий або тимчасово недоступний). Надішліть менший скріншот або опишіть питання текстом.',
      );
      return;
    }
    await processIncomingClientMessage(ctx, { text: caption, mediaType, fileId, imageDataUrl });
  });

  bot.on(['message:document', 'message:voice', 'message:video'], async (ctx) => {
    const { mediaType, fileId, caption } = extractMediaFromMessage(ctx.message);
    await processIncomingClientMessage(ctx, { text: caption, mediaType, fileId });
  });

  bot.on('message:text', async (ctx, next) => {
    if (ALL_MENU_LABELS.includes(ctx.message.text) || ctx.message.text.startsWith('/')) return next();
    await processIncomingClientMessage(ctx, { text: ctx.message.text.trim() });
  });
}
