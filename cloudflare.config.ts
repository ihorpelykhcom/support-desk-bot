import { bindings, defineConfig, triggers } from 'cf/config';

const botId = process.env.BOT_ID ?? 'support-desk-bot';
const publicUrl = process.env.PUBLIC_URL ?? 'https://bot.example.com';
const botDomain = process.env.BOT_DOMAIN;
const adminIds = process.env.ADMIN_IDS ?? '8331424769';

export default defineConfig({
  worker: {
    name: 'support-desk-bot',
    entrypoint: './src/worker-api.ts',
    compatibilityFlags: ['nodejs_compat'],
    workersDev: true,
    compatibilityDate: '2026-12-06',
    ...(botDomain ? { domains: [botDomain] } : {}),
    observability: {
      enabled: true,
      traces: { enabled: true, headSamplingRate: 0.1 },
      logs: { enabled: true, invocationLogs: true },
    },
    triggers: [triggers.scheduled({ schedule: '0 * * * *' })],
    env: {
      BACKEND_API_URL: bindings.text(process.env.BACKEND_API_URL ?? 'https://demo.api.ihorcore.com'),
      INTERNAL_API_SECRET: bindings.secret(),
      BOT_ID: bindings.text(botId),
      PUBLIC_URL: bindings.text(publicUrl),
      BOT_TOKEN: bindings.secret(),
      WEBHOOK_SECRET: bindings.secret(),
      NVIDIA_API_KEY: bindings.secret(),
      AI_BASE_URL: bindings.text('https://integrate.api.nvidia.com/v1'),
      AI_MODEL: bindings.text('nvidia/nemotron-3.5-super-vl-120b-a12b'),
      SERVICE_NAME: bindings.text('NovaCloud'),
      SERVICE_DESCRIPTION: bindings.text('Хмарний сервіс та підтримка 24/7: ШІ-асистент відповідає миттєво, а живий оператор підключається за потреби.'),
      ADMIN_IDS: bindings.text(adminIds),
      TIME_ZONE: bindings.text('Europe/Kyiv'),
      WORK_HOURS_START: bindings.text('9'),
      WORK_HOURS_END: bindings.text('20'),
      RATE_LIMIT_PER_MINUTE: bindings.text('8'),
      AUTO_CLOSE_HOURS: bindings.text('48'),
    },
  },
});
