import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { CONFIG, type TradesConfig } from '../config.js';

export interface SignedDownload {
  url: string;
  expiresAt: string;
}

interface DownloadTokenPayload {
  key: string;
  filename: string;
  contentType: string;
  exp: number;
}

const sha256Hex = (data: Buffer | string) => createHash('sha256').update(data).digest('hex');
const hmac = (key: Buffer | string, data: string) =>
  createHmac('sha256', key).update(data).digest();
/** AWS SigV4 requires strict RFC 3986 percent-encoding (%20 for spaces, never '+'). */
const encodeRfc3986 = (v: string) =>
  encodeURIComponent(v).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/**
 * Private SafeTrade object vault (BIZ-01):
 * - Uses S3 / Cloudflare R2 with native AWS SigV4 + 60-second presigned GET URLs when configured.
 * - Falls back to a private local vault directory (never exposed statically) with 60-second
 *   HMAC-SHA256 signed download tokens served through `/trades/downloads/:token`.
 */
@Injectable()
export class ObjectStorageService {
  constructor(@Inject(CONFIG) private readonly config: TradesConfig) {}

  private get s3Config() {
    const { s3Endpoint, s3Bucket, s3AccessKeyId, s3SecretAccessKey, s3Region } = this.config;
    if (!s3Endpoint || !s3Bucket || !s3AccessKeyId || !s3SecretAccessKey) return null;
    return {
      endpoint: s3Endpoint.replace(/\/$/, ''),
      bucket: s3Bucket,
      accessKeyId: s3AccessKeyId,
      secretAccessKey: s3SecretAccessKey,
      region: s3Region,
    };
  }

  private safeLocalPath(storageKey: string): string {
    const root = resolve(this.config.fileStorageDir);
    const full = resolve(root, storageKey);
    const rel = relative(root, full);
    if (!rel || rel.startsWith('..') || isAbsolute(rel) || !full.startsWith(`${root}${sep}`)) {
      throw new ForbiddenException('Invalid storage key');
    }
    return full;
  }

  async put(storageKey: string, buffer: Buffer, contentType: string): Promise<void> {
    const s3 = this.s3Config;
    if (s3) {
      await this.s3Put(s3, storageKey, buffer, contentType);
      return;
    }
    const target = this.safeLocalPath(storageKey);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, buffer, { mode: 0o600 });
  }

  signDownload(
    storageKey: string,
    filename: string,
    contentType: string,
    ttlSeconds = 60,
  ): SignedDownload {
    const s3 = this.s3Config;
    const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();
    if (s3) {
      return {
        url: this.s3PresignGet(s3, storageKey, filename, ttlSeconds),
        expiresAt,
      };
    }
    const payload: DownloadTokenPayload = {
      key: storageKey,
      filename,
      contentType,
      exp: Date.now() + ttlSeconds * 1000,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = createHmac('sha256', this.config.internalKey).update(encoded).digest('base64url');
    return {
      url: `/api/bff/trades/downloads/${encoded}.${sig}`,
      expiresAt,
    };
  }

  async readByToken(
    token: string,
  ): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
    const dot = token.indexOf('.');
    if (dot <= 0) throw new ForbiddenException('Invalid download link');
    const encoded = token.slice(0, dot);
    const sig = token.slice(dot + 1);
    const expected = createHmac('sha256', this.config.internalKey)
      .update(encoded)
      .digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new ForbiddenException('Invalid download link');
    }
    let payload: DownloadTokenPayload;
    try {
      payload = JSON.parse(
        Buffer.from(encoded, 'base64url').toString('utf8'),
      ) as DownloadTokenPayload;
    } catch {
      throw new ForbiddenException('Invalid download link');
    }
    if (Date.now() > payload.exp) {
      throw new ForbiddenException('Download link has expired; request a new link');
    }
    try {
      const buffer = await readFile(this.safeLocalPath(payload.key));
      return { buffer, filename: payload.filename, contentType: payload.contentType };
    } catch {
      throw new NotFoundException('File not found');
    }
  }

  private signingKey(secret: string, dateStamp: string, region: string) {
    const kDate = hmac(`AWS4${secret}`, dateStamp);
    const kRegion = hmac(kDate, region);
    const kService = hmac(kRegion, 's3');
    return hmac(kService, 'aws4_request');
  }

  private async s3Put(
    s3: NonNullable<ObjectStorageService['s3Config']>,
    key: string,
    body: Buffer,
    contentType: string,
  ) {
    const url = new URL(
      `${s3.endpoint}/${s3.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`,
    );
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const payloadHash = sha256Hex(body);
    const canonicalHeaders = `content-type:${contentType}\nhost:${url.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
    const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';
    const canonicalRequest = [
      'PUT',
      url.pathname,
      '',
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join('\n');
    const scope = `${dateStamp}/${s3.region}/s3/aws4_request`;
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join(
      '\n',
    );
    const signature = createHmac(
      'sha256',
      this.signingKey(s3.secretAccessKey, dateStamp, s3.region),
    )
      .update(stringToSign)
      .digest('hex');

    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        'Content-Type': contentType,
        'x-amz-content-sha256': payloadHash,
        'x-amz-date': amzDate,
        Authorization: `AWS4-HMAC-SHA256 Credential=${s3.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
      },
      body: new Uint8Array(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`S3 upload failed (${res.status})`);
  }

  private s3PresignGet(
    s3: NonNullable<ObjectStorageService['s3Config']>,
    key: string,
    filename: string,
    ttlSeconds: number,
  ): string {
    const url = new URL(
      `${s3.endpoint}/${s3.bucket}/${key.split('/').map(encodeURIComponent).join('/')}`,
    );
    const now = new Date();
    const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
    const dateStamp = amzDate.slice(0, 8);
    const scope = `${dateStamp}/${s3.region}/s3/aws4_request`;
    const queryPairs: [string, string][] = [
      ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
      ['X-Amz-Credential', `${s3.accessKeyId}/${scope}`],
      ['X-Amz-Date', amzDate],
      ['X-Amz-Expires', String(ttlSeconds)],
      ['X-Amz-SignedHeaders', 'host'],
      [
        'response-content-disposition',
        `attachment; filename="${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
      ],
    ];
    queryPairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const canonicalQuery = queryPairs
      .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
      .join('&');
    const canonicalRequest = [
      'GET',
      url.pathname,
      canonicalQuery,
      `host:${url.host}\n`,
      'host',
      'UNSIGNED-PAYLOAD',
    ].join('\n');
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join(
      '\n',
    );
    const signature = createHmac(
      'sha256',
      this.signingKey(s3.secretAccessKey, dateStamp, s3.region),
    )
      .update(stringToSign)
      .digest('hex');
    return `${url.origin}${url.pathname}?${canonicalQuery}&X-Amz-Signature=${signature}`;
  }
}
