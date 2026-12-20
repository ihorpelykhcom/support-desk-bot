import { InlineKeyboard } from 'grammy';
import type { Bot } from 'grammy';
import { escapeHtml, safeHtmlChunk, TELEGRAM_MESSAGE_LIMIT, truncatePlainText } from '../../shared/html.ts';
import { MENU_LABELS } from '../../shared/menu-labels.ts';
import { safeAnswerCallback, safeEditOrReply } from '../../shared/telegram.ts';
import { faqKeyboard } from './keyboards.ts';
import type { SupportService } from './service.ts';

export function registerFaqHandlers(bot: Bot, supportService: SupportService): void {
  bot.hears(MENU_LABELS.FAQ, async (ctx) => {
    const articles = await supportService.listFaq();
    if (!articles.length) {
      await ctx.reply('Розділ частих питань ще наповнюється. Просто напишіть ваше питання у чат.');
      return;
    }
    await ctx.reply('📚 <b>Часті питання:</b> оберіть тему, щоб переглянути відповідь.', {
      parse_mode: 'HTML',
      reply_markup: faqKeyboard(articles),
    });
  });

  bot.callbackQuery('faq:list', async (ctx) => {
    await safeAnswerCallback(ctx);
    const articles = await supportService.listFaq();
    await safeEditOrReply(ctx, '📚 <b>Часті питання:</b> оберіть тему.', {
      parse_mode: 'HTML',
      reply_markup: faqKeyboard(articles),
    }, { edit: true });
  });

  bot.callbackQuery(/^faq:(\d+)$/, async (ctx) => {
    await safeAnswerCallback(ctx);
    const article = await supportService.findFaqArticle(Number(ctx.match[1]));
    if (!article || !article.active) {
      await safeEditOrReply(ctx, 'Статтю не знайдено.');
      return;
    }
    const header = `📚 <b>${escapeHtml(truncatePlainText(article.title, 200))}</b>\n<i>${escapeHtml(truncatePlainText(article.category, 100))}</i>\n\n`;
    const bodyChunks = safeHtmlChunk(article.content, Math.max(200, TELEGRAM_MESSAGE_LIMIT - header.length - 32));
    const replyMarkup = new InlineKeyboard()
      .text('← До списку FAQ', 'faq:list')
      .row()
      .text('👨‍💻 Покликати оператора', 'ticket:escalate:0');

    await safeEditOrReply(
      ctx,
      `${header}${bodyChunks[0] ?? ''}`,
      { parse_mode: 'HTML', ...(bodyChunks.length <= 1 ? { reply_markup: replyMarkup } : {}) },
      { edit: true },
    );

    for (let i = 1; i < bodyChunks.length; i += 1) {
      const isLast = i === bodyChunks.length - 1;
      await ctx.reply(bodyChunks[i], {
        parse_mode: 'HTML',
        ...(isLast ? { reply_markup: replyMarkup } : {}),
      });
    }
  });
}
