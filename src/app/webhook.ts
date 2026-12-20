import type { ExecutionContext, ScheduledController } from '@cloudflare/workers-types';
import { webhookCallback } from 'grammy';
import type { Bot } from 'grammy';
import { createBot } from './create-bot.ts';
import { loadConfig } from '../config/env.ts';
import { constantTimeEqual } from '../shared/crypto.ts';
import type { AppConfig, Env, WaitUntilFn } from '../shared/types.ts';

let cachedBotInfo: Bot['botInfo'] | null = null;
let cachedBotToken: string | null = null;

function configurationForRequest(env: Env): AppConfig | null {
  try {
    return loadConfig(env);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(JSON.stringify({ event: 'worker_configuration_error', error: message }));
    return null;
  }
}

function getWaitUntil(executionCtx?: ExecutionContext): WaitUntilFn | undefined {
  return typeof executionCtx?.waitUntil === 'function'
    ? (promise) => executionCtx.waitUntil(promise)
    : undefined;
}

export async function handleTelegramWebhook(
  request: Request,
  env: Env,
  executionCtx?: ExecutionContext,
): Promise<Response> {
  const config = configurationForRequest(env);
  if (!config) return new Response('Worker is not configured', { status: 503 });

  const supplied = request.headers.get('X-Telegram-Bot-Api-Secret-Token') ?? '';
  if (!(await constantTimeEqual(config.webhookSecret, supplied))) {
    return new Response('Unauthorized', { status: 401 });
  }

  const botInfo = cachedBotToken === config.botToken ? cachedBotInfo : null;
  const waitUntil = getWaitUntil(executionCtx);
  const { bot } = createBot(config, { botInfo, waitUntil });

  try {
    if (!botInfo) {
      await bot.init();
      cachedBotInfo = bot.botInfo;
      cachedBotToken = config.botToken;
    }
    return await webhookCallback(bot, 'cloudflare-mod')(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(JSON.stringify({ event: 'webhook_handler_failed', error: message }));
    return new Response('Internal server error', { status: 500 });
  }
}

export async function handleScheduled(
  _event: ScheduledController,
  env: Env,
  executionCtx?: ExecutionContext,
): Promise<void> {
  const config = configurationForRequest(env);
  if (!config) return;
  const waitUntil = getWaitUntil(executionCtx);
  const { bot, supportService } = createBot(config, { waitUntil });
  await supportService.runScheduledJobs(bot.api);
}
