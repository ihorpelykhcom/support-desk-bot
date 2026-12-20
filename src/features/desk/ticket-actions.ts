import { InlineKeyboard } from 'grammy';
import type { Bot, Context } from 'grammy';
import { renderTemplate, truncatePlainText } from '../../shared/html.ts';
import { safeAnswerCallback, safeEditOrReply } from '../../shared/telegram.ts';
import type { TicketListFilter } from '../../shared/types.ts';
import { csatKeyboard } from '../tickets/keyboards.ts';
import type { DeskService } from './service.ts';
import { deliverOperatorMessageToClient } from './views.ts';
import type { DeskViews } from './views.ts';

export interface DeskActionDeps {
  deskService: DeskService;
  views: DeskViews;
  isAdmin: (ctx: Context) => boolean;
}

export function registerDeskTicketActions(
  bot: Bot,
  { deskService, views, isAdmin }: DeskActionDeps,
): void {
  bot.callbackQuery(/^desk:claim:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    const ticketId = Number(ctx.match[1]);
    const result = await deskService.claimTicket(ctx.from.id, ticketId);
    if (!result.ok) {
      await safeAnswerCallback(ctx, { text: 'Тікет уже закрито або не знайдено.' });
      return;
    }
    await safeAnswerCallback(ctx, { text: `Ви підключились до тікета #${ticketId}` });

    if (result.newlyAssigned) {
      await ctx.api.sendMessage(
        result.ticket.telegram_id,
        `👨‍💻 Оператор підключився до вашого звернення <b>#${ticketId}</b>.`,
        { parse_mode: 'HTML' },
      ).catch(() => {});
    }

    await ctx.reply(
      `🟢 <b>Режим чату з тікетом #${ticketId} активовано.</b>\nУсі ваші повідомлення, фото, файли, голос і відео зараз надсилатимуться клієнту.`,
      {
        parse_mode: 'HTML',
        reply_markup: new InlineKeyboard()
          .text('⚡ Шаблони', `desk:canned:${ticketId}`)
          .text('🔒 Нотатка', `desk:note:${ticketId}`).row()
          .text('🤖 Повернути на ШІ', `desk:to_ai:${ticketId}`)
          .text('✅ Закрити тікет', `desk:close:${ticketId}`).row()
          .text('⏸ Вийти з чату', 'desk:leave'),
      },
    );
  });

  bot.callbackQuery('desk:leave', async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    await deskService.clearSession(ctx.from.id);
    await safeAnswerCallback(ctx, { text: 'Сеанс завершено.' });
    await views.renderOverview(ctx, true);
  });

  bot.callbackQuery(/^desk:prio:(\d+):(waiting|open|closed):(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    const ticketId = Number(ctx.match[1]);
    const next = await deskService.cyclePriority(ticketId);
    await safeAnswerCallback(ctx, { text: next ? `Пріоритет: ${next}` : 'Тікет не знайдено.' });
    await views.renderTicketDetail(ctx, ticketId, ctx.match[2] as TicketListFilter, Number(ctx.match[3]), true);
  });

  bot.callbackQuery(/^desk:note:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    const ticketId = Number(ctx.match[1]);
    await deskService.setNoteDraft(ctx.from.id, ticketId);
    await safeAnswerCallback(ctx);
    await safeEditOrReply(
      ctx,
      `🔒 <b>Приватна нотатка для тікета #${ticketId}</b>\n\nНадішліть текст нотатки (клієнт її НЕ побачить) або /cancel:`,
      { parse_mode: 'HTML', reply_markup: new InlineKeyboard().text('❌ Скасувати', 'desk:leave') },
      { edit: true },
    );
  });

  bot.callbackQuery(/^desk:kb_from_ticket:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    const ticketId = Number(ctx.match[1]);
    const ok = await deskService.startKbDraftFromTicket(ctx.from.id, ticketId);
    if (!ok) {
      await safeAnswerCallback(ctx, { text: 'У тікеті немає текстової відповіді для KB.' });
      return;
    }
    await safeAnswerCallback(ctx);
    await safeEditOrReply(
      ctx,
      `📚 <b>Збереження тікета #${ticketId} у базу знань (крок 1/2)</b>\n\nТекст відповіді вже скопійовано. Введіть категорію:`,
      { parse_mode: 'HTML', reply_markup: new InlineKeyboard().text('❌ Скасувати', 'desk:leave') },
      { edit: true },
    );
  });

  bot.callbackQuery(/^desk:canned:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    await safeAnswerCallback(ctx);
    const ticketId = Number(ctx.match[1]);
    const templates = await deskService.listActiveCanned();
    const keyboard = new InlineKeyboard();
    for (const tpl of templates) {
      keyboard.text(truncatePlainText(tpl.label, 42), `desk:send_canned:${ticketId}:${tpl.id}`).row();
    }
    keyboard.text('← До тікета', `desk:view:${ticketId}:open:0`);
    await safeEditOrReply(
      ctx,
      templates.length ? `⚡ <b>Швидкі шаблони для тікета #${ticketId}:</b>` : 'Активних шаблонів ще немає.',
      { parse_mode: 'HTML', reply_markup: keyboard },
      { edit: true },
    );
  });

  bot.callbackQuery(/^desk:send_canned:(\d+):(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    const ticketId = Number(ctx.match[1]);
    const tpl = await deskService.findCannedById(Number(ctx.match[2]));
    if (!tpl || !tpl.active) return safeAnswerCallback(ctx, { text: 'Шаблон не знайдено.' });

    const claim = await deskService.claimTicket(ctx.from.id, ticketId);
    if (!claim.ok) return safeAnswerCallback(ctx, { text: 'Тікет уже закрито.' });

    const renderedText = renderTemplate(tpl.text, {
      name: claim.ticket.first_name ?? claim.ticket.username,
      ticketId,
    });
    const sent = await deskService.sendOperatorReply(ctx.from.id, ticketId, { text: renderedText });
    if (!sent.ok) return safeAnswerCallback(ctx, { text: 'Тікет уже закрито.' });

    try {
      await deliverOperatorMessageToClient(ctx, sent.ticket, { text: renderedText });
      await safeAnswerCallback(ctx, { text: 'Шаблон надіслано клієнту ✅' });
    } catch (error) {
      console.error(JSON.stringify({ event: 'canned_delivery_failed', ticketId, error: String(error) }));
      await safeAnswerCallback(ctx, { text: '⚠️ Не вдалося доставити повідомлення клієнту.' });
    }
    await views.renderTicketDetail(ctx, ticketId, 'open', 0, true);
  });

  bot.callbackQuery(/^desk:to_ai:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    const ticketId = Number(ctx.match[1]);
    const result = await deskService.returnToAi(ctx.from.id, ticketId);
    if (!result.ok) return safeAnswerCallback(ctx, { text: 'Тікет уже закрито.' });
    await safeAnswerCallback(ctx, { text: 'Тікет повернуто на ШІ 🤖' });
    await ctx.api.sendMessage(
      result.ticket.telegram_id,
      `🤖 Звернення <b>#${ticketId}</b> знову обслуговує ШІ-асистент.`,
      { parse_mode: 'HTML' },
    ).catch(() => {});
    await views.renderOverview(ctx, true);
  });

  bot.callbackQuery(/^desk:close:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    const ticketId = Number(ctx.match[1]);
    const result = await deskService.closeTicket(ticketId);
    if (!result.ok) return safeAnswerCallback(ctx, { text: 'Тікет уже закрито.' });
    await safeAnswerCallback(ctx, { text: `Тікет #${ticketId} закрито ✅` });
    await ctx.api.sendMessage(
      result.ticket.telegram_id,
      `✅ Оператор закрив ваше звернення <b>#${ticketId}</b>. Будемо вдячні за оцінку:`,
      { parse_mode: 'HTML', reply_markup: csatKeyboard(ticketId) },
    ).catch(() => {});
    await views.renderOverview(ctx, true);
  });
}
