import { describe, expect, it } from 'vitest';
import { detectOffPlatformScam } from './scam-detector.js';

describe('detectOffPlatformScam (Phase 5 Trust & Safety)', () => {
  it('flags off-platform payment lures (PayPal, crypto, direct bKash, Telegram payment)', () => {
    expect(detectOffPlatformScam('Pay me directly on PayPal to skip fees')).toMatchObject({
      warning: true,
      signals: expect.arrayContaining(['off_platform_payment_app']),
    });
    expect(detectOffPlatformScam('Send USDT to my crypto wallet instead')).toMatchObject({
      warning: true,
      signals: expect.arrayContaining(['crypto_transfer']),
    });
    expect(detectOffPlatformScam('Send money directly to my personal bKash number')).toMatchObject({
      warning: true,
      signals: expect.arrayContaining(['direct_mobile_money']),
    });
    expect(detectOffPlatformScam('Message me on Telegram for cheaper payment')).toMatchObject({
      warning: true,
      signals: expect.arrayContaining(['off_platform_messenger_pay']),
    });
    // Multiline bypass attempt
    expect(detectOffPlatformScam('send money directly\nto my bkash')).toMatchObject({
      warning: true,
      signals: expect.arrayContaining(['direct_mobile_money']),
    });
  });

  it('does not flag normal game asset or commission messages', () => {
    expect(
      detectOffPlatformScam('Can you export the character sprite sheet in 64x64 PNG for Godot?'),
    ).toEqual({ warning: false, signals: [] });
  });
});
