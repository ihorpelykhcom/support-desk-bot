import type { ExecutionContext, ScheduledController } from '@cloudflare/workers-types';
import { handleScheduled, handleTelegramWebhook } from './app/webhook.ts';
import type { Env } from './shared/types.ts';

async function healthResponse(env: { DB?: D1Database; BOT_ID?: string }): Promise<Response> {
  let db: 'ok' | 'error' = 'ok';
  try {
    if (!env.DB) throw new Error('missing_db');
    await env.DB.prepare('SELECT 1').first();
  } catch {
    db = 'error';
  }
  return new Response(
    JSON.stringify({
      ok: db === 'ok',
      botId: env.BOT_ID ?? null,
      db,
      timestamp: new Date().toISOString(),
    }),
    {
      status: db === 'ok' ? 200 : 503,
      headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    },
  );
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (request.method === 'GET' && pathname === '/health') return healthResponse(env);
    if (request.method === 'GET' && pathname === '/') {
      return new Response('Support desk bot is running');
    }
    if (request.method === 'POST' && (pathname === '/webhook' || pathname === '/telegram')) {
      return handleTelegramWebhook(request, env, ctx);
    }
    return new Response('Not found', { status: 404 });
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const task = handleScheduled(event, env, ctx);
    if (typeof ctx?.waitUntil === 'function') {
      ctx.waitUntil(task);
    } else {
      await task;
    }
  },
};
