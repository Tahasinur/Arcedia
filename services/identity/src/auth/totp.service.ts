import { Inject, Injectable } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { generateSecret, generateURI, verify } from 'otplib';
import QRCode from 'qrcode';
import { CONFIG, type IdentityConfig } from '../config.js';
import { decrypt, encrypt, sha256 } from '../crypto.js';

/** Unambiguous 31-character alphabet (omits 0/o/1/i/l) with uniform randomInt sampling. */
const RECOVERY_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** RFC 6238 TOTP (30 s steps, ±1 step of clock drift). Secrets are encrypted at rest. */
@Injectable()
export class TotpService {
  constructor(@Inject(CONFIG) private readonly config: IdentityConfig) {}

  async createSecret(email: string) {
    const secret = generateSecret();
    const otpauthUrl = generateURI({ secret, label: email, issuer: 'Arcedia' });
    return {
      secret,
      otpauthUrl,
      qrCode: await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 220 }),
      encrypted: encrypt(secret, this.config.encryptionKey),
    };
  }

  /** Returns the matched 30s time-step on success (for replay tracking), or null on failure. */
  async verifyStep(encryptedSecret: string, code: string): Promise<number | null> {
    if (!/^\d{6}$/.test(code)) return null;
    const secret = decrypt(encryptedSecret, this.config.encryptionKey);
    const result = (await verify({ secret, token: code, epochTolerance: 30 })) as {
      valid: boolean;
      delta?: number;
      timeStep?: number;
    };
    if (!result.valid) return null;
    return result.timeStep ?? Math.floor(Date.now() / 1000 / 30) + (result.delta ?? 0);
  }

  async check(encryptedSecret: string, code: string): Promise<boolean> {
    return (await this.verifyStep(encryptedSecret, code)) !== null;
  }

  /** Ten unbiased one-time recovery codes like `k3f9-x2m8`; only their hashes are stored. */
  recoveryCodes() {
    const codes = Array.from({ length: 10 }, () => {
      let raw = '';
      for (let i = 0; i < 8; i++) {
        raw += RECOVERY_ALPHABET[randomInt(0, RECOVERY_ALPHABET.length)];
      }
      return `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
    });
    return { codes, hashes: codes.map((c) => sha256(c)) };
  }
}
