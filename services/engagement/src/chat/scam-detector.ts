export interface ScamCheckResult {
  warning: boolean;
  signals: string[];
}

const OFF_PLATFORM_RULES: { id: string; pattern: RegExp }[] = [
  {
    id: 'off_platform_payment_app',
    pattern:
      /\b(paypal|venmo|cash\s*app|zelle|western\s*union|moneygram|payoneer|wise\.com|skrill)\b/i,
  },
  {
    id: 'crypto_transfer',
    pattern: /\b(usdt|bitcoin|btc|ethereum|eth|crypto\s*wallet|binance\s*pay)\b/i,
  },
  {
    id: 'direct_mobile_money',
    pattern:
      /\b(send\s+(?:money|to|me|directly)|pay\s+(?:me\s+)?directly|personal\s+number|outside\s+arcedia)\b.*?\b(bkash|nagad|rocket|bank|account|number)\b|\b(bkash|nagad|rocket)\b.*?\b(personal|send\s+money|direct|outside)\b/is,
  },
  {
    id: 'off_platform_messenger_pay',
    pattern:
      /\b(whatsapp|telegram|discord|signal|gmail)\b.*?\b(pay|payment|invoice|transfer|cheaper|fee|deposit|advance)\b|\b(pay|payment|invoice|transfer|cheaper|fee|deposit|advance)\b.*?\b(whatsapp|telegram|discord|signal|gmail)\b/is,
  },
];

/**
 * Automated Phase 5 Trust & Safety detector for off-platform payment lures in buyer↔creator chat.
 * Flags messages without blocking benign game-dev conversation so SafeTrade warnings render live.
 */
export function detectOffPlatformScam(text: string): ScamCheckResult {
  const signals: string[] = [];
  for (const rule of OFF_PLATFORM_RULES) {
    if (rule.pattern.test(text)) signals.push(rule.id);
  }
  return { warning: signals.length > 0, signals };
}
