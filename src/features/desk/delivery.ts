import { InlineKeyboard } from 'grammy';
import type { Context } from 'grammy';
import { sendMediaOrText } from '../../shared/media.ts';
import type { MediaType, TicketWithUser } from '../../shared/types.ts';

export function mainDeskKeyboard(): InlineKeyboard {
  return new InlineKeyboard()
    .text('🚨 Очікують', 'desk:list:waiting:0')
    .text('📂 Усі відкриті', 'desk:list:open:0').row()
    .text('✅ Закриті', 'desk:list:closed:0')
    .text('📚 База знань', 'desk:kb').row()
    .text('⚡ Шаблони', 'desk:canned_admin')
    .text('⚙️ Режим роботи', 'desk:mode').row()
    .text('🔄 Оновити', 'desk:overview');
}

export async function deliverOperatorMessageToClient(
  ctx: Context,
  ticket: TicketWithUser,
  { text = '', mediaType = null, fileId = null }: { text?: string; mediaType?: MediaType; fileId?: string | null },
): Promise<void> {
  const prefix = `👨‍💻 <b>Оператор (тікет #${ticket.id}):</b>`;
  await sendMediaOrText(ctx.api, ticket.telegram_id, prefix, { text, mediaType, fileId });
}
