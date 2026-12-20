import { InlineKeyboard } from 'grammy';
import type { Bot, Context } from 'grammy';
import { extractMediaFromMessage } from '../../shared/media.ts';
import { ALL_MENU_LABELS } from '../../shared/menu-labels.ts';
import { safeAnswerCallback, safeEditOrReply } from '../../shared/telegram.ts';
import type { SupportMode } from '../../shared/types.ts';
import { renderCannedAdmin } from './canned-views.ts';
import type { DeskService } from './service.ts';
import { deliverOperatorMessageToClient, mainDeskKeyboard } from './views.ts';
import type { DeskViews } from './views.ts';

export interface DeskInputDeps {
  deskService: DeskService;
  views: DeskViews;
  isAdmin: (ctx: Context) => boolean;
}

export function registerDeskInputHandlers(
  bot: Bot,
  { deskService, views, isAdmin }: DeskInputDeps,
): void {
  bot.callbackQuery('desk:kb', async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    await safeAnswerCallback(ctx);
    await views.renderKb(ctx, true);
  });

  bot.callbackQuery(/^desk:kb_toggle:(\d+)$/, async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    await deskService.toggleKbArticle(Number(ctx.match[1]));
    await safeAnswerCallback(ctx, { text: 'Статус статті оновлено.' });
    await views.renderKb(ctx, true);
  });

  bot.callbackQuery('desk:kb_add', async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    await deskService.saveKbDraft(ctx.from.id, { step: 'category', category: null, title: null, content: null });
    await safeAnswerCallback(ctx);
    await safeEditOrReply(ctx, '➕ <b>Нова стаття бази знань (крок 1/3)</b>\n\nВведіть категорію (наприклад: <i>Тарифи та оплата</i>):', {
      parse_mode: 'HTML',
      reply_markup: new InlineKeyboard().text('❌ Скасувати', 'desk:leave'),
    }, { edit: true });
  });

  bot.callbackQuery('desk:mode', async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    await safeAnswerCallback(ctx);
    await views.renderModeSelector(ctx, true);
  });

  bot.callbackQuery(/^desk:set_mode:(hybrid|ai_only|operator_only)$/, async (ctx) => {
    if (!isAdmin(ctx)) return safeAnswerCallback(ctx, { text: 'Немає доступу.' });
    await deskService.setSupportMode(ctx.match[1] as SupportMode);
    await safeAnswerCallback(ctx, { text: 'Режим підтримки оновлено ✅' });
    await views.renderModeSelector(ctx, true);
  });

  bot.on(['message:text', 'message:photo', 'message:document', 'message:voice', 'message:video'], async (ctx, next) => {
    if (!isAdmin(ctx)) return next();

    const text = ctx.message.text?.trim() ?? ctx.message.caption?.trim() ?? '';
    if (ctx.message.text && (ALL_MENU_LABELS.includes(ctx.message.text) || ctx.message.text.startsWith('/'))) {
      return next();
    }

    const session = await deskService.getSession(ctx.from.id);
    if (!session) return next();

    if (session.kb_draft_step) {
      if (!ctx.message.text) {
        await ctx.reply('⚠️ Для створення статті бази знань надішліть текстове повідомлення або /cancel для скасування.');
        return;
      }
      if (session.kb_draft_step === 'category') {
        await deskService.saveKbDraft(ctx.from.id, { step: 'title', category: text.slice(0, 80) });
        await ctx.reply(
          session.kb_draft_content
            ? '➕ <b>Крок 2/2:</b> Введіть заголовок статті (текст відповіді вже скопійовано):'
            : '➕ <b>Крок 2/3:</b> Введіть заголовок статті:',
          { parse_mode: 'HTML' },
        );
        return;
      }
      if (session.kb_draft_step === 'title') {
        const title = text.slice(0, 140);
        if (session.kb_draft_content) {
          const category = session.kb_draft_category || 'Загальне';
          const id = await deskService.createKbArticle({
            category,
            title,
            keywords: `${category} ${title}`,
            content: session.kb_draft_content.slice(0, 3000),
          });
          await deskService.clearSession(ctx.from.id);
          await ctx.reply(`✅ Статтю <b>#${id}</b> збережено у базу знань!`, {
            parse_mode: 'HTML',
            reply_markup: mainDeskKeyboard(),
          });
          return;
        }
        await deskService.saveKbDraft(ctx.from.id, { step: 'content', title });
        await ctx.reply('➕ <b>Крок 3/3:</b> Введіть текст відповіді (ШІ використовуватиме його для відповідей клієнтам):', {
          parse_mode: 'HTML',
        });
        return;
      }
      if (session.kb_draft_step === 'content') {
        const category = session.kb_draft_category || 'Загальне';
        const title = session.kb_draft_title || 'Без назви';
        const id = await deskService.createKbArticle({
          category,
          title,
          keywords: `${category} ${title}`,
          content: text.slice(0, 3000),
        });
        await deskService.clearSession(ctx.from.id);
        await ctx.reply(`✅ Статтю <b>#${id}</b> додано до бази знань! ШІ вже може її використовувати.`, {
          parse_mode: 'HTML',
          reply_markup: mainDeskKeyboard(),
        });
        return;
      }
    }

    if (session.note_ticket_id) {
      if (!ctx.message.text) {
        await ctx.reply('⚠️ Для приватної нотатки надішліть текст або /cancel для скасування.');
        return;
      }
      await deskService.addInternalNote(session.note_ticket_id, ctx.from.id, text);
      const ticketId = session.note_ticket_id;
      await deskService.clearSession(ctx.from.id);
      await ctx.reply(`🔒 Приватну нотатку збережено у тікет <b>#${ticketId}</b>.`, { parse_mode: 'HTML' });
      await views.renderTicketDetail(ctx, ticketId, 'open', 0, false);
      return;
    }

    if (session.canned_draft_step) {
      if (!ctx.message.text) {
        await ctx.reply('⚠️ Для створення шаблону надішліть текст або /cancel для скасування.');
        return;
      }
      if (session.canned_draft_step === 'label') {
        await deskService.saveCannedDraft(ctx.from.id, 'text', text.slice(0, 60));
        await ctx.reply('➕ <b>Крок 2/2:</b> Введіть текст шаблону (доступні <code>{name}</code> та <code>{ticket_id}</code>):', {
          parse_mode: 'HTML',
        });
        return;
      }
      const id = await deskService.createCanned({ label: session.canned_draft_label || 'Шаблон', text });
      await deskService.clearSession(ctx.from.id);
      await ctx.reply(`✅ Шаблон <b>#${id}</b> створено!`, { parse_mode: 'HTML' });
      await renderCannedAdmin(ctx, deskService, false);
      return;
    }

    if (!session.active_ticket_id) return next();

    const { mediaType, fileId } = extractMediaFromMessage(ctx.message);
    const sent = await deskService.sendOperatorReply(ctx.from.id, session.active_ticket_id, { text, mediaType, fileId });
    if (!sent.ok) {
      await ctx.reply('Цей тікет уже закрито. Сеанс чату завершено.', { reply_markup: mainDeskKeyboard() });
      return;
    }

    try {
      await deliverOperatorMessageToClient(ctx, sent.ticket, { text, mediaType, fileId });
    } catch (error) {
      console.error(JSON.stringify({ event: 'operator_reply_delivery_failed', ticketId: sent.ticket.id, error: String(error) }));
      await ctx.reply('⚠️ Не вдалося доставити повідомлення клієнту (можливо, він заблокував бота).');
    }
  });
}
