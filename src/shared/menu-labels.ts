export const MENU_LABELS = Object.freeze({
  ASK: '💬 Задати питання',
  FAQ: '📚 Часті питання',
  MY_TICKETS: '🎫 Мої звернення',
  OPERATOR: '👨‍💻 Покликати оператора',
} as const);

export const ALL_MENU_LABELS: readonly string[] = Object.freeze(Object.values(MENU_LABELS));
