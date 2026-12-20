import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAiJsonResponse } from '../src/features/ai/gateway.ts';
import { rankArticles } from '../src/features/kb/repository.ts';
import type { KbRepository } from '../src/features/kb/repository.ts';
import type { DeskRepository } from '../src/features/desk/repository.ts';
import type { TicketRepository } from '../src/features/tickets/repository.ts';
import { createSupportService } from '../src/features/tickets/service.ts';
import type { D1Database } from '@cloudflare/workers-types';
import { createDeskRepository, sortDeskTickets } from '../src/features/desk/repository.ts';
import { createTicketRepository } from '../src/features/tickets/repository.ts';
import { formatCaptionHtml, renderTemplate, safeHtmlChunk, truncatePlainText } from '../src/shared/html.ts';
import { isWithinWorkHours } from '../src/shared/time.ts';
import type { AiGateway } from '../src/shared/types.ts';

const baseConfig = {
  serviceName: 'NovaCloud',
  timeZone: 'Europe/Kyiv',
  workHoursStart: 9,
  workHoursEnd: 20,
  rateLimitPerMinute: 5,
  autoCloseHours: 48,
};

test('parseAiJsonResponse parses clean JSON, fenced JSON, and strips <think> tags', () => {
  const withThink = '<think>reasoning here</think>\n```json\n{"answer":"Тариф Pro коштує 699 грн.","escalate":false,"category":"Тарифи","summary":"Питання про ціну Pro"}\n```';
  const parsed = parseAiJsonResponse(withThink);
  assert.equal(parsed.answer, 'Тариф Pro коштує 699 грн.');
  assert.equal(parsed.escalate, false);
  assert.equal(parsed.category, 'Тарифи');
  assert.equal(parsed.summary, 'Питання про ціну Pro');

  const plain = parseAiJsonResponse('Просто текстова відповідь');
  assert.equal(plain.answer, 'Просто текстова відповідь');
  assert.equal(plain.escalate, false);
});

test('rankArticles prioritizes keyword and title matches', () => {
  const articles = [
    { id: 1, category: 'Оплата', title: 'Тарифи', keywords: 'тариф,ціна', content: 'Pro 699 грн' },
    { id: 2, category: 'Оплата', title: 'Повернення коштів', keywords: 'повернення,рефанд', content: '14 днів' },
    { id: 3, category: 'Тех', title: 'Помилка 502', keywords: '502,помилка', content: 'Перезапустіть' },
  ];
  const top = rankArticles(articles, 'Хочу зробити рефанд повернення', 2);
  assert.equal(top[0].id, 2);
});

test('isWithinWorkHours respects Europe/Kyiv time zone', () => {
  // Winter EET = UTC+2 -> 10:00Z = 12:00 Kyiv (inside 9..20)
  assert.equal(isWithinWorkHours('Europe/Kyiv', 9, 20, new Date('2026-12-07T10:00:00.000Z')), true);
  // 21:00Z = 23:00 Kyiv (outside 9..20)
  assert.equal(isWithinWorkHours('Europe/Kyiv', 9, 20, new Date('2026-12-07T21:00:00.000Z')), false);
});

test('supportService escalates automatically when AI sets escalate=true in hybrid mode', async () => {
  let escalatedArgs: { id: number; summary?: string | null; category?: string | null } | null = null;
  const ticketRepository = {
    saveUser: async () => {},
    countRecentClientMessages: async () => 0,
    getSupportMode: async () => 'hybrid' as const,
    findOpenForUser: async () => null,
    create: async () => ({ id: 101, telegram_id: '555', status: 'ai_active' as const, handled_by: 'ai' as const }),
    listRecentMessages: async () => [],
    addMessage: async () => {},
    recordAiTurn: async () => {},
    escalateToOperator: async (id: number, args?: { summary?: string | null; category?: string | null }) => {
      escalatedArgs = { id, ...args };
    },
    findById: async () => ({
      id: 101,
      telegram_id: '555',
      status: 'waiting_operator' as const,
      handled_by: 'operator' as const,
      ai_summary: 'Клієнт просить повернення коштів',
    }),
  } as unknown as TicketRepository;

  const kbRepository = {
    findRelevant: async () => [{ id: 1, category: 'Оплата', title: 'Повернення', keywords: '', content: 'Через оператора' }],
  } as unknown as KbRepository;

  const aiGateway = {
    isConfigured: () => true,
    generateSupportReply: async () => ({
      answer: 'Повернення коштів оформлює оператор білінгу — передаю звернення.',
      escalate: true,
      category: 'Тарифи та оплата',
      summary: 'Клієнт просить повернення коштів',
    }),
  } as unknown as AiGateway;

  const service = createSupportService({
    ticketRepository,
    kbRepository,
    deskRepository: {} as DeskRepository,
    aiGateway,
    config: baseConfig,
  });

  const result = await service.handleClientMessage({
    user: { id: 555, username: 'alice', first_name: 'Alice' },
    text: 'Поверніть будь ласка гроші за оплату',
  });

  assert.equal(result.kind, 'ai_escalated');
  assert.equal(result.ticket.id, 101);
  assert.ok(escalatedArgs);
  assert.equal((escalatedArgs as { id: number; summary?: string | null }).id, 101);
  assert.equal((escalatedArgs as { id: number; summary?: string | null }).summary, 'Клієнт просить повернення коштів');
});

test('supportService enforces per-minute rate limit', async () => {
  const service = createSupportService({
    ticketRepository: {
      saveUser: async () => {},
      countRecentClientMessages: async () => 5,
    } as unknown as TicketRepository,
    kbRepository: {} as KbRepository,
    deskRepository: {} as DeskRepository,
    aiGateway: {} as AiGateway,
    config: baseConfig,
  });

  const result = await service.handleClientMessage({
    user: { id: 555 },
    text: 'spam',
  });
  assert.deepEqual(result, { kind: 'rate_limited' });
});

test('HTML-safe truncation and chunking never split entities and honor limits', () => {
  const raw = 'a<b&c>d"e\'f'.repeat(20);
  const chunks = safeHtmlChunk(raw, 40);
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) {
    assert.ok(chunk.length <= 40, `Chunk length ${chunk.length} exceeds 40`);
    // Ensure no truncated HTML entity at chunk boundary.
    assert.doesNotMatch(chunk, /&(?:[a-z#0-9]*)$/i);
  }

  const caption = formatCaptionHtml('<b>Op:</b>', '<tag>&'.repeat(300), 1024);
  assert.ok(caption.length <= 1024);
  assert.doesNotMatch(caption, /&(?:[a-z#0-9]*)$/i);

  assert.equal(truncatePlainText('hello world', 5), 'hell…');
  assert.equal(truncatePlainText('ok', 5), 'ok');
});

test('returnToAi resets handled_by to ai and rate enforces rating IS NULL guard', async () => {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  const fakeDb = {
    prepare(sql: string) {
      return {
        bind(...params: unknown[]) {
          queries.push({ sql, params });
          return {
            run: async () => ({ meta: { changes: 0 } }),
            first: async () => null,
            all: async () => ({ results: [] }),
          };
        },
      };
    },
  } as unknown as D1Database;

  const repo = createTicketRepository(fakeDb);
  await repo.returnToAi(42);
  assert.match(queries[0].sql, /handled_by\s*=\s*'ai'/i);
  assert.match(queries[0].sql, /assigned_operator_id\s*=\s*NULL/i);

  const saved = await repo.rate(42, '555', 5);
  assert.equal(saved, false);
  assert.match(queries[1].sql, /AND\s+rating\s+IS\s+NULL/i);
  assert.deepEqual(queries[1].params, [5, 42, '555']);
});

test('renderTemplate replaces {name} and {ticket_id} placeholders with fallbacks', () => {
  assert.equal(
    renderTemplate('Вітаємо, {name}! Тікет #{ticket_id}.', { name: 'Олена', ticketId: 77 }),
    'Вітаємо, Олена! Тікет #77.',
  );
  assert.equal(
    renderTemplate('Вітаємо, {name}! Тікет #{ticket_id}.', { name: null, ticketId: 12 }),
    'Вітаємо, клієнте! Тікет #12.',
  );
});

test('sortDeskTickets orders urgent tickets first, then status, then recency', () => {
  const sorted = sortDeskTickets([
    { id: 1, status: 'waiting_operator', priority: 'low', last_message_at: 300 },
    { id: 2, status: 'ai_active', priority: 'normal', last_message_at: 500 },
    { id: 3, status: 'waiting_operator', priority: 'normal', last_message_at: 200 },
    { id: 4, status: 'in_progress', priority: 'urgent', last_message_at: 100 },
    { id: 5, status: 'waiting_operator', priority: 'urgent', last_message_at: 50 },
  ]);
  assert.deepEqual(sorted.map((t) => t.id), [5, 4, 3, 2, 1]);
});

test('saveKbDraft clears stale fields when starting a new draft (step=category)', async () => {
  let capturedSql = '';
  const fakeDb = {
    prepare(sql: string) {
      capturedSql = sql;
      return {
        bind: () => ({ run: async () => ({ meta: { changes: 1 } }) }),
      };
    },
  } as unknown as D1Database;

  const deskRepo = createDeskRepository(fakeDb);
  await deskRepo.saveKbDraft('1', { step: 'category', category: null, title: null, content: null });
  assert.match(capturedSql, /kb_draft_category\s*=\s*excluded\.kb_draft_category/);
  assert.match(capturedSql, /kb_draft_title\s*=\s*excluded\.kb_draft_title/);
  assert.match(capturedSql, /kb_draft_content\s*=\s*excluded\.kb_draft_content/);
});

test('escalateByClient returns alreadyWaiting=true without re-escalating', async () => {
  let escalateCalled = false;
  const service = createSupportService({
    ticketRepository: {
      saveUser: async () => {},
      getSupportMode: async () => 'hybrid' as const,
      findOpenForUser: async () => ({
        id: 88,
        telegram_id: '555',
        status: 'waiting_operator' as const,
        handled_by: 'operator' as const,
      }),
      escalateToOperator: async () => { escalateCalled = true; },
    } as unknown as TicketRepository,
    kbRepository: {} as KbRepository,
    deskRepository: {} as DeskRepository,
    aiGateway: {} as AiGateway,
    config: baseConfig,
  });

  const result = await service.escalateByClient({ id: 555 });
  assert.equal(result.ok, true);
  if (result.ok && !result.alreadyAssigned) {
    assert.equal(result.alreadyWaiting, true);
  } else {
    assert.fail('Expected alreadyWaiting result');
  }
  assert.equal(escalateCalled, false);
});
