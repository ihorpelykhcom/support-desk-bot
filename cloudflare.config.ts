import { bindings, defineConfig, triggers } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'support-desk-bot',
    entrypoint: './src/index.ts',
    compatibilityDate: '2026-12-06',
    observability: {
      enabled: true,
      traces: { enabled: true, headSamplingRate: 0.1 },
      logs: { enabled: true, invocationLogs: true },
    },
    triggers: [triggers.scheduled({ schedule: '0 * * * *' })],
    env: {
      DB: bindings.d1({ name: 'salon-booking-db', id: 'YOUR_D1_DATABASE_ID' }),
      BOT_ID: bindings.text('your-bot-id'),
      PUBLIC_URL: bindings.text('https://bot.example.com'),
      BOT_TOKEN: bindings.secret(),
      WEBHOOK_SECRET: bindings.secret(),
      NVIDIA_API_KEY: bindings.secret(),
      AI_BASE_URL: bindings.text('https://integrate.api.nvidia.com/v1'),
      AI_MODEL: bindings.text('nvidia/nemotron-3.5-super-vl-120b-a12b'),
      SERVICE_NAME: bindings.text('NovaCloud'),
      SERVICE_DESCRIPTION: bindings.text('Хмарний сервіс та підтримка 24/7: ШІ-асистент відповідає миттєво, а живий оператор підключається за потреби.'),
      ADMIN_IDS: bindings.text('YOUR_TELEGRAM_USER_ID'),
      TIME_ZONE: bindings.text('Europe/Kyiv'),
      WORK_HOURS_START: bindings.text('9'),
      WORK_HOURS_END: bindings.text('20'),
      RATE_LIMIT_PER_MINUTE: bindings.text('8'),
      AUTO_CLOSE_HOURS: bindings.text('48'),
    },
  },
});
