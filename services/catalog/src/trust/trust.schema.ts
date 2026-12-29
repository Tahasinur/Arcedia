import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { randomUUID } from 'node:crypto';

const id = { type: String, default: () => randomUUID() };

export const REPORT_REASONS = [
  'copyright',
  'malware',
  'misleading',
  'prohibited_content',
  'off_platform_scam',
  'harassment',
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

@Schema({ collection: 'moderation_reports', timestamps: true })
export class ModerationReport {
  @Prop(id) _id: string;
  @Prop({ type: String, enum: ['product', 'user'], required: true, index: true })
  targetType: 'product' | 'user';
  @Prop({ required: true, index: true }) targetId: string;
  @Prop({ required: true, index: true }) reporterId: string;
  @Prop({ type: String, enum: REPORT_REASONS, required: true }) reason: ReportReason;
  @Prop({ required: true, maxlength: 2000 }) details: string;
  @Prop({ type: String, enum: ['open', 'dismissed', 'actioned'], default: 'open', index: true })
  status: 'open' | 'dismissed' | 'actioned';
  @Prop({ type: String, default: null }) resolutionNote: string | null;
  createdAt: Date;
  updatedAt: Date;
}
export const ModerationReportSchema = SchemaFactory.createForClass(ModerationReport);

@Schema({ collection: 'dmca_claims', timestamps: true })
export class DmcaClaim {
  @Prop(id) _id: string;
  @Prop({ required: true, index: true }) productId: string;
  @Prop({ required: true, index: true }) storeId: string;
  @Prop({ required: true }) productTitle: string;
  @Prop({ type: String, default: null }) reporterId: string | null;
  @Prop({ required: true }) claimantName: string;
  @Prop({ required: true }) claimantEmail: string;
  @Prop({ required: true }) originalWorkUrl: string;
  @Prop({ required: true, maxlength: 3000 }) statement: string;
  @Prop({ required: true }) signature: string;
  @Prop({ type: String, default: null }) fileSha256: string | null;
  @Prop({
    type: String,
    enum: ['open', 'takedown_enforced', 'dismissed'],
    default: 'open',
    index: true,
  })
  status: 'open' | 'takedown_enforced' | 'dismissed';
  @Prop({ type: Date, default: null }) resolvedAt: Date | null;
  createdAt: Date;
}
export const DmcaClaimSchema = SchemaFactory.createForClass(DmcaClaim);

/** SHA-256 hashes of DMCA-takedown files to prevent re-upload of infringing work. */
@Schema({ collection: 'blocked_file_hashes', timestamps: true })
export class BlockedFileHash {
  @Prop(id) _id: string;
  @Prop({ required: true, unique: true }) sha256: string;
  @Prop({ required: true }) claimId: string;
  @Prop({ required: true }) reason: string;
  createdAt: Date;
}
export const BlockedFileHashSchema = SchemaFactory.createForClass(BlockedFileHash);
