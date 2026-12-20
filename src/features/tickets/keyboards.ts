import { InlineKeyboard, Keyboard } from 'grammy';
import { MENU_LABELS } from '../../shared/menu-labels.ts';
import type { KbArticle } from '../../shared/types.ts';

export function mainMenuKeyboard(): Keyboard {
  return new Keyboard()
    .text(MENU_LABELS.ASK).text(MENU_LABELS.FAQ).row()
    .text(MENU_LABELS.MY_TICKETS).text(MENU_LABELS.OPERATOR)
    .resized();
}

export function aiReplyKeyboard(
  ticketId: number,
  { showOperatorButton = true }: { showOperatorButton?: boolean } = {},
): InlineKeyboard {
  const keyboard = new InlineKeyboard().text('✅ Допомогло (закрити)', `ticket:resolve:${ticketId}`);
  if (showOperatorButton) {
    keyboard.row().text('👨‍💻 Покликати оператора', `ticket:escalate:${ticketId}`);
  }
  return keyboard;
}

export function csatKeyboard(ticketId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text('1 ⭐', `ticket:rate:${ticketId}:1`)
    .text('2 ⭐', `ticket:rate:${ticketId}:2`)
    .text('3 ⭐', `ticket:rate:${ticketId}:3`)
    .text('4 ⭐', `ticket:rate:${ticketId}:4`)
    .text('5 ⭐', `ticket:rate:${ticketId}:5`);
}

export function faqKeyboard(articles: KbArticle[]): InlineKeyboard {
  const keyboard = new InlineKeyboard();
  for (const article of articles) {
    keyboard.text(`${article.category} · ${article.title}`.slice(0, 60), `faq:${article.id}`).row();
  }
  return keyboard;
}

export function operatorAlertKeyboard(ticketId: number): InlineKeyboard {
  return new InlineKeyboard()
    .text(`✋ Взяти тікет #${ticketId}`, `desk:claim:${ticketId}`)
    .text('📋 Деталі', `desk:view:${ticketId}:open:0`);
}
