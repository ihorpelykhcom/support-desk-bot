import type { AppConfig, Env } from '../shared/types.ts';

function readInteger(
  env: Partial<Env>,
  key: 'WORK_HOURS_START' | 'WORK_HOURS_END' | 'RATE_LIMIT_PER_MINUTE' | 'AUTO_CLOSE_HOURS',
  fallback: number,
  min = 0,
): number {
  const value = Number(env[key] ?? fallback);
  if (!Number.isInteger(value) || value < min) {
    throw new Error(`${key} must be an integer greater than or equal to ${min}`);
  }
  return value;
}

export function loadConfig(env: Partial<Env>): AppConfig {
  const missing: string[] = [];
  if (!env.BOT_TOKEN) missing.push('BOT_TOKEN');
  if (!env.WEBHOOK_SECRET) missing.push('WEBHOOK_SECRET');
  if (!env.DB) missing.push('DB binding');
  if (missing.length) throw new Error(`Missing configuration: ${missing.join(', ')}`);

  return Object.freeze({
    botToken: env.BOT_TOKEN!,
    webhookSecret: env.WEBHOOK_SECRET!,
    backendApiUrl: (env.BACKEND_API_URL || '').trim().replace(/\/+$/, ''),
    internalApiSecret: (env.INTERNAL_API_SECRET || '').trim(),
    nvidiaApiKey: env.NVIDIA_API_KEY || '',
    aiBaseUrl: (env.AI_BASE_URL || 'https://integrate.api.nvidia.com/v1').replace(/\/+$/, ''),
    aiModel: env.AI_MODEL || 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    serviceName: env.SERVICE_NAME || 'NovaCloud',
    serviceDescription: env.SERVICE_DESCRIPTION || 'Підтримка 24/7: ШІ-асистент відповідає миттєво, а живий оператор підключається за потреби.',
    adminIds: new Set((env.ADMIN_IDS || '').split(',').map((id) => id.trim()).filter(Boolean)),
    timeZone: env.TIME_ZONE || 'Europe/Kyiv',
    workHoursStart: readInteger(env, 'WORK_HOURS_START', 9, 0),
    workHoursEnd: readInteger(env, 'WORK_HOURS_END', 20, 1),
    rateLimitPerMinute: readInteger(env, 'RATE_LIMIT_PER_MINUTE', 8, 1),
    autoCloseHours: readInteger(env, 'AUTO_CLOSE_HOURS', 48, 1),
    db: env.DB!,
  });
}
