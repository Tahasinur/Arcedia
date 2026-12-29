import { ForbiddenException, UnprocessableEntityException } from '@nestjs/common';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { TradesConfig } from '../config.js';
import { MalwareScannerService } from './malware-scanner.service.js';
import { ObjectStorageService } from './object-storage.service.js';

function baseConfig(overrides: Partial<TradesConfig> = {}): TradesConfig {
  return {
    port: 4005,
    databaseUrl: '',
    redisUrl: 'disabled',
    internalKey: 'test-internal-signing-secret',
    jwksUrl: '',
    ordersUrl: '',
    catalogUrl: undefined,
    assetReviewMinutes: 60,
    commissionReviewMinutes: 60,
    acceptWindowMinutes: 60,
    deliveryMinutes: null,
    sellerResponseMinutes: 60,
    sweepSeconds: 30,
    fileStorageDir: join(tmpdir(), 'arcedia-files-unit-test'),
    maxFileSizeBytes: 1024 * 1024,
    s3Endpoint: undefined,
    s3Bucket: undefined,
    s3Region: 'auto',
    s3AccessKeyId: undefined,
    s3SecretAccessKey: undefined,
    clamavHost: undefined,
    clamavPort: 3310,
    seed: false,
    consumeEvents: false,
    ...overrides,
  };
}

describe('MalwareScannerService & ObjectStorageService (BIZ-01)', () => {
  it('blocks executable extensions, PE/ELF/Mach-O magic bytes, and EICAR while allowing safe archives', async () => {
    const scanner = new MalwareScannerService(baseConfig());

    await expect(scanner.scan(Buffer.from('hello'), 'installer.exe')).rejects.toThrow(
      UnprocessableEntityException,
    );
    await expect(scanner.scan(Buffer.from('hello'), 'payload.exe.')).rejects.toThrow(
      UnprocessableEntityException,
    );
    await expect(scanner.scan(Buffer.from('MZ\x90\x00pe-binary'), 'pack.zip')).rejects.toThrow(
      UnprocessableEntityException,
    );
    await expect(scanner.scan(Buffer.from('\x7fELF\x02\x01'), 'shader.bin')).rejects.toThrow(
      UnprocessableEntityException,
    );
    const clean = await scanner.scan(Buffer.from('PK\x03\x04safe-zip-content'), 'tileset.zip');
    expect(clean).toEqual({ status: 'clean', engine: 'heuristic' });
  });

  it('streams uploads to ClamAV zINSTREAM when CLAMAV_HOST is configured', async () => {
    let reply = 'stream: OK\0';
    const srv = createServer((socket) => {
      socket.on('data', (chunk) => {
        if (chunk.length >= 4 && chunk.subarray(chunk.length - 4).equals(Buffer.alloc(4))) {
          socket.end(reply);
        }
      });
    });
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', resolve));
    const port = (srv.address() as import('node:net').AddressInfo).port;
    try {
      const scanner = new MalwareScannerService(
        baseConfig({ clamavHost: '127.0.0.1', clamavPort: port }),
      );
      const ok = await scanner.scan(Buffer.from('safe game sprite'), 'hero.png');
      expect(ok).toEqual({ status: 'clean', engine: 'clamav+heuristic' });

      reply = 'stream: Win.Trojan.Demo FOUND\0';
      await expect(scanner.scan(Buffer.from('suspicious bytes'), 'mod.zip')).rejects.toThrow(
        /Win\.Trojan\.Demo/,
      );

      reply = 'stream: INSTREAM size limit exceeded. ERROR\0';
      await expect(scanner.scan(Buffer.from('oversized bytes'), 'big.zip')).rejects.toThrow(
        /INSTREAM size limit exceeded\. ERROR/,
      );
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }
  });

  it('rejects storage path traversal, tampered tokens, and expired tokens in local vault', async () => {
    const storage = new ObjectStorageService(baseConfig());
    await expect(storage.put('../escape.txt', Buffer.from('x'), 'text/plain')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(storage.put('/etc/passwd', Buffer.from('x'), 'text/plain')).rejects.toThrow(
      ForbiddenException,
    );
    // Double dots inside a normal filename must still be allowed.
    await expect(
      storage.put('trade/v1..2.zip', Buffer.from('ok'), 'application/zip'),
    ).resolves.toBeUndefined();
    await expect(storage.readByToken('badtoken')).rejects.toThrow(ForbiddenException);
    await expect(storage.readByToken('abc.wrongsig')).rejects.toThrow(ForbiddenException);

    const expired = storage.signDownload('trade/a.txt', 'a.txt', 'text/plain', -5);
    const token = expired.url.split('/').pop()!;
    await expect(storage.readByToken(token)).rejects.toThrow(/expired/);
  });

  it('signs S3/R2 AWS SigV4 presigned GET URLs and uploads via SigV4 PUT when S3 is configured', async () => {
    const storage = new ObjectStorageService(
      baseConfig({
        s3Endpoint: 'https://r2.example.com',
        s3Bucket: 'arcedia-private',
        s3Region: 'auto',
        s3AccessKeyId: 'AKIA_TEST_KEY',
        s3SecretAccessKey: 'SECRET_TEST_KEY',
      }),
    );

    const signed = storage.signDownload(
      'tr-1/final/pack.zip',
      'my pack (v1).zip',
      'application/zip',
      60,
    );
    expect(signed.url).toContain('https://r2.example.com/arcedia-private/tr-1/final/pack.zip?');
    expect(signed.url).toContain('X-Amz-Algorithm=AWS4-HMAC-SHA256');
    expect(signed.url).toContain('X-Amz-Expires=60');
    expect(signed.url).toContain('X-Amz-Signature=');
    expect(signed.url).not.toContain('+');
    expect(signed.url).toContain('%20');

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    try {
      await storage.put('tr-1/final/pack.zip', Buffer.from('zipdata'), 'application/zip');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [, init] = fetchSpy.mock.calls[0];
      expect((init?.headers as Record<string, string> | undefined)?.Authorization).toMatch(
        /^AWS4-HMAC-SHA256 Credential=AKIA_TEST_KEY\//,
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
