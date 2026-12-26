import botWorker from './index.ts';
import { createBackendDB } from './shared/backend-db.ts';

interface ApiBackedEnv extends Record<string, unknown> {
  BOT_ID?: string;
  BACKEND_API_URL?: string;
  INTERNAL_API_SECRET?: string;
}

function wrapEnv(env: ApiBackedEnv): Record<string, unknown> {
  const backendApiUrl = String(env.BACKEND_API_URL || 'https://demo.api.ihorcore.com').replace(/\/+$/, '');
  const internalApiSecret = String(env.INTERNAL_API_SECRET || '');
  const botId = String(env.BOT_ID || 'support-desk-bot');

  return {
    ...env,
    BOT_ID: botId,
    BACKEND_API_URL: backendApiUrl,
    INTERNAL_API_SECRET: internalApiSecret,
    DB: createBackendDB({
      bot: botId,
      backendApiUrl,
      internalApiSecret,
    }),
  };
}

export default {
  async fetch(request: Request, env: ApiBackedEnv, ctx: ExecutionContext): Promise<Response> {
    const wrapped = wrapEnv(env);
    return (botWorker as { fetch(r: Request, e: Record<string, unknown>, c: ExecutionContext): Promise<Response> }).fetch(
      request,
      wrapped,
      ctx,
    );
  },
  async scheduled(controller: ScheduledController, env: ApiBackedEnv, ctx: ExecutionContext): Promise<void> {
    const wrapped = wrapEnv(env);
    const handler = (botWorker as { scheduled?: (ev: ScheduledController, e: Record<string, unknown>, c: ExecutionContext) => Promise<void> }).scheduled;
    if (handler) {
      await handler(controller, wrapped, ctx);
    }
  },
};
