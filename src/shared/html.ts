const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export const TELEGRAM_MESSAGE_LIMIT = 4096;
export const TELEGRAM_CAPTION_LIMIT = 1024;

export function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"']/g, (character) => HTML_ENTITIES[character] ?? character);
}

export function truncatePlainText(value: unknown, maxLength: number): string {
  const text = String(value ?? '');
  if (maxLength <= 0) return '';
  const codePoints = Array.from(text);
  if (codePoints.length <= maxLength) return text;
  if (maxLength === 1) return '…';
  return `${codePoints.slice(0, maxLength - 1).join('')}…`;
}

/**
 * Splits raw plain text into escaped HTML chunks guaranteed to stay within maxLength.
 * Slices raw code points first, then escapes HTML, so no entity is ever broken.
 */
export function safeHtmlChunk(rawText: string, maxLength = TELEGRAM_MESSAGE_LIMIT): string[] {
  const source = String(rawText ?? '');
  if (!source) return [];
  const limit = Math.max(16, maxLength);
  const codePoints = Array.from(source);
  const chunks: string[] = [];

  let index = 0;
  while (index < codePoints.length) {
    let end = Math.min(codePoints.length, index + limit);
    while (end > index) {
      const candidate = codePoints.slice(index, end).join('');
      const escaped = escapeHtml(candidate);
      if (escaped.length <= limit) {
        if (end < codePoints.length) {
          const newlinePos = candidate.lastIndexOf('\n');
          if (newlinePos > Math.floor(candidate.length * 0.5)) {
            const trimmed = candidate.slice(0, newlinePos);
            chunks.push(escapeHtml(trimmed));
            index += Array.from(trimmed).length + 1;
            break;
          }
        }
        chunks.push(escaped);
        index = end;
        break;
      }
      // Shrink proportionally to fit HTML expansion (worst case ~6x per char).
      const overflowRatio = limit / escaped.length;
      const nextLen = Math.max(1, Math.floor((end - index) * overflowRatio) - 1);
      end = index + Math.min(end - index - 1, nextLen);
    }
  }

  return chunks;
}

/**
 * Formats an HTML caption with a fixed HTML prefix and safely truncated/escaped plain body.
 */
export function formatCaptionHtml(
  prefixHtml: string,
  rawBody: string,
  maxLength = TELEGRAM_CAPTION_LIMIT,
): string {
  const body = String(rawBody ?? '');
  if (!body) return prefixHtml;
  const separator = '\n';
  const available = maxLength - prefixHtml.length - separator.length;
  if (available <= 0) return prefixHtml;

  const codePoints = Array.from(body);
  let sliceLen = Math.min(codePoints.length, available);
  while (sliceLen > 0) {
    const truncated = sliceLen < codePoints.length
      ? `${codePoints.slice(0, Math.max(0, sliceLen - 1)).join('')}…`
      : body;
    const escaped = escapeHtml(truncated);
    if (escaped.length <= available) {
      return `${prefixHtml}${separator}${escaped}`;
    }
    const ratio = available / escaped.length;
    sliceLen = Math.max(0, Math.min(sliceLen - 1, Math.floor(sliceLen * ratio)));
  }
  return prefixHtml;
}

export function renderTemplate(template: string, vars: { name?: string | null; ticketId?: number | string }): string {
  const safeName = vars.name?.trim() || 'клієнте';
  const safeTicketId = vars.ticketId !== undefined && vars.ticketId !== null ? String(vars.ticketId) : '';
  return String(template)
    .replaceAll('{name}', safeName)
    .replaceAll('{ticket_id}', safeTicketId);
}
