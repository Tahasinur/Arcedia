import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { asc, desc, eq, inArray, or, and } from 'drizzle-orm';
import { createHash, randomUUID } from 'node:crypto';
import { basename } from 'node:path';
import { buildPdf, licenseTerms, signCertificate, type TradeFileKind } from '@arcedia/contracts';
import type { AuthUser } from '@arcedia/service-kit';
import { CONFIG, type TradesConfig } from '../config.js';
import { DB, type Database } from '../db/database.module.js';
import {
  deliveries,
  downloadLog,
  tradeFiles,
  trades,
  type Trade,
  type TradeFile,
} from '../db/schema.js';
import { TradesService } from '../trades/trades.service.js';
import { MalwareScannerService } from './malware-scanner.service.js';
import { ObjectStorageService } from './object-storage.service.js';

export interface UploadFileInput {
  kind: TradeFileKind;
  filename: string;
  contentType: string;
  dataBase64: string;
  deliveryId?: string;
}

const ACTIVE_MIME_TYPES = new Set([
  'text/html',
  'image/svg+xml',
  'application/xhtml+xml',
  'text/javascript',
  'application/javascript',
  'application/x-javascript',
]);

function sanitizeFilename(raw: string): string {
  const base = basename(raw.trim()).replace(/[^a-zA-Z0-9._ -]/g, '_');
  const cleaned = base
    .replace(/^\.+/, '')
    .replace(/[.\s]+$/, '')
    .slice(0, 180)
    .trim();
  if (!cleaned) throw new BadRequestException('Provide a valid filename');
  return cleaned;
}

function safeMime(raw: string): string {
  const trimmed = raw.trim().toLowerCase().slice(0, 120);
  if (
    !/^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/.test(trimmed) ||
    ACTIVE_MIME_TYPES.has(trimmed)
  ) {
    return 'application/octet-stream';
  }
  return trimmed;
}

@Injectable()
export class TradeFilesService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CONFIG) private readonly config: TradesConfig,
    private readonly trades: TradesService,
    private readonly scanner: MalwareScannerService,
    private readonly storage: ObjectStorageService,
  ) {}

  isLocked(trade: Trade, file: TradeFile, role: 'buyer' | 'seller' | 'admin'): boolean {
    if (role === 'seller' || role === 'admin') return false;
    if (file.kind === 'preview' || file.kind === 'reference') return false;
    if (trade.type === 'commission') return trade.state !== 'completed';
    return !['reviewing', 'completed', 'disputed'].includes(trade.state);
  }

  async upload(tradeId: string, user: AuthUser, input: UploadFileInput) {
    const { trade, role } = await this.trades.forUser(tradeId, user);
    if (input.kind === 'preview' || input.kind === 'final') {
      if (role !== 'seller' && role !== 'admin') {
        throw new ForbiddenException('Only the creator can upload deliverable files');
      }
      if (!['in_progress', 'reviewing', 'disputed', 'completed'].includes(trade.state)) {
        throw new BadRequestException('Deliverable files cannot be uploaded in this trade state');
      }
    } else if (role !== 'buyer' && role !== 'seller' && role !== 'admin') {
      throw new ForbiddenException();
    } else if (
      !['pending_acceptance', 'in_progress', 'reviewing', 'disputed'].includes(trade.state)
    ) {
      throw new BadRequestException('Reference files cannot be uploaded after the trade closes');
    }

    if (input.deliveryId) {
      const [delivery] = await this.db
        .select({ id: deliveries.id })
        .from(deliveries)
        .where(and(eq(deliveries.id, input.deliveryId), eq(deliveries.tradeId, trade.id)));
      if (!delivery) throw new BadRequestException('Delivery does not belong to this trade');
    }

    const filename = sanitizeFilename(input.filename);
    const maxBase64Len = Math.ceil((this.config.maxFileSizeBytes * 4) / 3) + 4;
    if (input.dataBase64.length > maxBase64Len) {
      throw new BadRequestException(
        `File exceeds maximum allowed size (${Math.round(this.config.maxFileSizeBytes / (1024 * 1024))} MB)`,
      );
    }
    const cleanB64 = input.dataBase64.replace(/\s+/g, '');
    if (!cleanB64 || !/^[A-Za-z0-9+/]*={0,2}$/.test(cleanB64)) {
      throw new BadRequestException('Invalid base64 file payload');
    }
    const buffer = Buffer.from(cleanB64, 'base64');
    if (buffer.length === 0) throw new BadRequestException('File payload is empty');
    if (buffer.length > this.config.maxFileSizeBytes) {
      throw new BadRequestException(
        `File exceeds maximum allowed size (${Math.round(this.config.maxFileSizeBytes / (1024 * 1024))} MB)`,
      );
    }

    const scan = await this.scanner.scan(buffer, filename);
    const sha256 = createHash('sha256').update(buffer).digest('hex');
    if (this.config.catalogUrl) {
      try {
        const res = await fetch(
          `${this.config.catalogUrl.replace(/\/+$/, '')}/dmca/blocked-hashes/${sha256}`,
          { signal: AbortSignal.timeout(3000) },
        );
        if (res.ok) {
          const check = (await res.json()) as { blocked?: boolean };
          if (check.blocked) {
            throw new UnprocessableEntityException(
              'File blocked due to a validated DMCA copyright takedown',
            );
          }
        }
      } catch (err) {
        if (err instanceof UnprocessableEntityException) throw err;
      }
    }
    const storageKey = `${trade.id}/${input.kind}/${randomUUID()}-${filename.replace(/\s+/g, '_')}`;
    const contentType = safeMime(input.contentType);
    const watermarked = input.kind === 'preview' && contentType.startsWith('image/');

    await this.storage.put(storageKey, buffer, contentType);

    const [created] = await this.db
      .insert(tradeFiles)
      .values({
        tradeId: trade.id,
        deliveryId: input.deliveryId ?? null,
        kind: input.kind,
        filename,
        contentType,
        sizeBytes: buffer.length,
        sha256,
        storageKey,
        scanStatus: scan.status,
        watermarked,
        uploadedBy: user.sub,
      })
      .returning();

    return {
      ...created,
      locked: this.isLocked(trade, created, role),
    };
  }

  async list(tradeId: string, user: AuthUser) {
    const { trade, role } = await this.trades.forUser(tradeId, user);
    const [files, tradeDeliveries] = await Promise.all([
      this.db
        .select()
        .from(tradeFiles)
        .where(eq(tradeFiles.tradeId, trade.id))
        .orderBy(asc(tradeFiles.createdAt)),
      this.db
        .select()
        .from(deliveries)
        .where(eq(deliveries.tradeId, trade.id))
        .orderBy(asc(deliveries.version)),
    ]);
    return {
      deliveries: tradeDeliveries,
      files: files.map((f) => ({
        id: f.id,
        tradeId: f.tradeId,
        deliveryId: f.deliveryId,
        kind: f.kind,
        filename: f.filename,
        contentType: f.contentType,
        sizeBytes: Number(f.sizeBytes),
        sha256: f.sha256,
        scanStatus: f.scanStatus,
        watermarked: f.watermarked,
        createdAt: f.createdAt,
        locked: this.isLocked(trade, f, role),
      })),
    };
  }

  async createDownloadUrl(
    tradeId: string,
    fileId: string,
    user: AuthUser,
    meta: { ip?: string; userAgent?: string },
  ) {
    const { trade, role } = await this.trades.forUser(tradeId, user);
    const [file] = await this.db
      .select()
      .from(tradeFiles)
      .where(and(eq(tradeFiles.id, fileId), eq(tradeFiles.tradeId, trade.id)));
    if (!file) throw new NotFoundException('File not found');

    if (this.isLocked(trade, file, role)) {
      throw new ForbiddenException(
        trade.type === 'commission'
          ? 'Final commission files unlock when you approve the delivery'
          : 'Files are locked until payment is confirmed',
      );
    }

    const signed = this.storage.signDownload(file.storageKey, file.filename, file.contentType, 60);
    await this.db.insert(downloadLog).values({
      tradeId: trade.id,
      fileId: file.id,
      userId: user.sub,
      ip: meta.ip?.slice(0, 64) ?? null,
      userAgent: meta.userAgent?.slice(0, 300) ?? null,
    });

    return {
      url: signed.url,
      expiresAt: signed.expiresAt,
      filename: file.filename,
      contentType: file.contentType,
      sizeBytes: Number(file.sizeBytes),
      sha256: file.sha256,
    };
  }

  readSignedDownload(token: string) {
    return this.storage.readByToken(token);
  }

  async buildLicenseCertificate(tradeId: string, user: AuthUser) {
    const { trade } = await this.trades.forUser(tradeId, user);
    const unlocked =
      trade.state === 'completed' || (trade.type === 'asset' && trade.state === 'reviewing');
    if (!unlocked) {
      throw new ForbiddenException('License certificate unlocks once the deliverable is unlocked');
    }

    const files = await this.db
      .select()
      .from(tradeFiles)
      .where(and(eq(tradeFiles.tradeId, trade.id), eq(tradeFiles.kind, 'final')))
      .orderBy(asc(tradeFiles.createdAt));

    const licenseId = `LIC-${trade.reference}`;
    const digestInput = [
      licenseId,
      trade.id,
      trade.buyerId,
      trade.storeId,
      trade.license,
      ...files.map((f) => f.sha256),
    ].join('|');
    const seal = signCertificate(digestInput, this.config.internalKey);

    const pdf = buildPdf({
      title: 'Signed License Certificate',
      subtitle: `${trade.title} (${trade.type === 'commission' ? 'Custom Commission' : 'Digital Asset'})`,
      metadata: {
        'License ID': licenseId,
        'Trade Reference': trade.reference,
        'Order Number': `#${trade.orderNumber}`,
        'License Tier': trade.license.toUpperCase(),
        'Licensed Buyer': trade.buyerName,
        Creator: trade.storeName,
        'Asset Version': trade.assetVersion ?? '1.0.0',
        'Issued At': new Date().toISOString(),
        'Verification Seal (HMAC-SHA256)': seal,
      },
      sections: [
        {
          heading: 'Grant of Rights & Restrictions',
          lines: licenseTerms(trade.license),
        },
        {
          heading: 'Verified Deliverable Checksums (SHA-256)',
          lines:
            files.length > 0
              ? files.map(
                  (f) => `${f.filename} (${Number(f.sizeBytes)} bytes) - SHA-256: ${f.sha256}`,
                )
              : ['Deliverable archive verified via Arcedia SafeTrade escrow.'],
        },
      ],
      footer: `Arcedia SafeTrade License Registry | ${licenseId} | Seal ${seal}`,
    });

    return { filename: `arcedia-license-${trade.reference}.pdf`, pdf, seal, licenseId };
  }

  /** Buyer Library (BIZ-10): all unlocked assets & completed commissions with file summaries. */
  async library(user: AuthUser) {
    const unlockedTrades = await this.db
      .select()
      .from(trades)
      .where(
        and(
          eq(trades.buyerId, user.sub),
          or(
            eq(trades.state, 'completed'),
            and(eq(trades.type, 'asset'), eq(trades.state, 'reviewing')),
          ),
        ),
      )
      .orderBy(desc(trades.updatedAt))
      .limit(200);

    if (unlockedTrades.length === 0) return [];
    const tradeIds = unlockedTrades.map((t) => t.id);
    const files = await this.db
      .select()
      .from(tradeFiles)
      .where(and(inArray(tradeFiles.tradeId, tradeIds), eq(tradeFiles.kind, 'final')))
      .orderBy(asc(tradeFiles.createdAt));

    const byTrade = new Map<string, typeof files>();
    for (const f of files) {
      const list = byTrade.get(f.tradeId) ?? [];
      list.push(f);
      byTrade.set(f.tradeId, list);
    }

    return unlockedTrades.map((t) => ({
      tradeId: t.id,
      reference: t.reference,
      orderId: t.orderId,
      orderNumber: t.orderNumber,
      productId: t.productId,
      title: t.title,
      image: t.image,
      type: t.type,
      state: t.state,
      storeName: t.storeName,
      license: t.license,
      assetVersion: t.assetVersion ?? '1.0.0',
      updatedAt: t.updatedAt,
      files: (byTrade.get(t.id) ?? []).map((f) => ({
        id: f.id,
        filename: f.filename,
        sizeBytes: Number(f.sizeBytes),
        sha256: f.sha256,
        createdAt: f.createdAt,
      })),
    }));
  }
}
