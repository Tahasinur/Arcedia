import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  Length,
  Matches,
  MaxLength,
} from 'class-validator';
import { CurrentUser, Public, Roles, type AuthUser } from '@arcedia/service-kit';
import { REPORT_REASONS, type ReportReason } from './trust.schema.js';
import { TrustSafetyService } from './trust.service.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class CreateReportDto {
  @ApiProperty({ enum: ['product', 'user'] })
  @IsIn(['product', 'user'])
  targetType: 'product' | 'user';

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  targetId: string;

  @ApiProperty({ enum: REPORT_REASONS })
  @IsIn(REPORT_REASONS)
  reason: ReportReason;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @Length(10, 2000)
  details: string;
}

class ResolveReportDto {
  @ApiProperty({ enum: ['dismiss', 'takedown'] })
  @IsIn(['dismiss', 'takedown'])
  action: 'dismiss' | 'takedown';

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

class CreateDmcaDto {
  @ApiProperty({ description: 'Listing id or slug' })
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  productId: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  claimantName: string;

  @ApiProperty()
  @Transform(trim)
  @IsEmail()
  @MaxLength(254)
  claimantEmail: string;

  @ApiProperty()
  @Transform(trim)
  @IsUrl({ protocols: ['https'], require_protocol: true })
  @MaxLength(500)
  originalWorkUrl: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @Length(20, 3000)
  statement: string;

  @ApiProperty()
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  signature: string;

  @ApiPropertyOptional({ description: 'Optional SHA-256 hash of infringed file for deduplication' })
  @IsOptional()
  @Matches(/^[a-fA-F0-9]{64}$/)
  fileSha256?: string;
}

class EnforceDmcaDto {
  @ApiProperty({ enum: ['enforce', 'dismiss'] })
  @IsIn(['enforce', 'dismiss'])
  action: 'enforce' | 'dismiss';
}

@ApiTags('trust-safety')
@Controller()
export class TrustSafetyController {
  constructor(private readonly trust: TrustSafetyService) {}

  @ApiBearerAuth()
  @Post('reports')
  @ApiOperation({ summary: 'Reports a listing or user for moderation review' })
  submitReport(@CurrentUser() user: AuthUser, @Body() dto: CreateReportDto) {
    return this.trust.submitReport(user, dto);
  }

  @Public()
  @Post('dmca/claims')
  @ApiOperation({ summary: 'Submits a formal DMCA copyright takedown notice' })
  submitDmca(@CurrentUser() user: AuthUser | undefined, @Body() dto: CreateDmcaDto) {
    return this.trust.submitDmca(user, dto);
  }

  @Public()
  @Get('dmca/blocked-hashes/:sha256')
  @ApiOperation({ summary: 'Checks if a file SHA-256 hash is blocked by a DMCA takedown' })
  checkHash(@Param('sha256') sha256: string) {
    return this.trust.isHashBlocked(sha256);
  }

  @ApiBearerAuth()
  @Roles('admin')
  @Get('admin/reports')
  listReports(@Query('status') status?: 'open' | 'dismissed' | 'actioned') {
    return this.trust.listReports(status);
  }

  @ApiBearerAuth()
  @Roles('admin')
  @Patch('admin/reports/:id')
  resolveReport(@Param('id') id: string, @Body() dto: ResolveReportDto) {
    return this.trust.resolveReport(id, dto.action, dto.note);
  }

  @ApiBearerAuth()
  @Roles('admin')
  @Get('admin/dmca')
  listDmca(@Query('status') status?: 'open' | 'takedown_enforced' | 'dismissed') {
    return this.trust.listDmca(status);
  }

  @ApiBearerAuth()
  @Roles('admin')
  @Post('admin/dmca/:id/enforce')
  @HttpCode(200)
  enforceDmca(@Param('id') id: string, @Body() dto: EnforceDmcaDto) {
    return this.trust.enforceDmca(id, dto.action);
  }
}
