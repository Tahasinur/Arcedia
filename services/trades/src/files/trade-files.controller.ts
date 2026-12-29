import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
} from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import type { Request, Response } from 'express';
import { TRADE_FILE_KINDS, type TradeFileKind } from '@arcedia/contracts';
import { CurrentUser, Public, type AuthUser } from '@arcedia/service-kit';
import { TradeFilesService } from './trade-files.service.js';

class UploadTradeFileDto {
  @ApiProperty({ enum: TRADE_FILE_KINDS })
  @IsIn(TRADE_FILE_KINDS)
  kind: TradeFileKind;

  @ApiProperty({ example: 'tileset-v1.zip' })
  @IsString()
  @Length(1, 255)
  filename: string;

  @ApiProperty({ example: 'application/zip' })
  @IsString()
  @Length(3, 120)
  @Matches(/^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/i, {
    message: 'Invalid MIME contentType',
  })
  contentType: string;

  @ApiProperty({ description: 'Base64-encoded file bytes' })
  @IsString()
  @Length(1, 70_000_000)
  dataBase64: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  deliveryId?: string;
}

@ApiTags('trade-files')
@Controller('trades')
export class TradeFilesController {
  constructor(private readonly files: TradeFilesService) {}

  @ApiBearerAuth()
  @Get('library/mine')
  @ApiOperation({
    summary: 'Buyer Library: unlocked assets & completed commissions with downloads',
  })
  library(@CurrentUser() user: AuthUser) {
    return this.files.library(user);
  }

  @Public()
  @Get('downloads/:token')
  @ApiOperation({ summary: 'Streams a private SafeTrade deliverable via 60s signed token' })
  async downloadByToken(@Param('token') token: string, @Res() res: Response) {
    const { buffer, filename, contentType } = await this.files.readSignedDownload(token);
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const safeContentType =
      /^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}\/[a-z0-9][a-z0-9!#$&^_.+-]{0,63}$/i.test(contentType) &&
      ![
        'text/html',
        'image/svg+xml',
        'application/xhtml+xml',
        'text/javascript',
        'application/javascript',
        'application/x-javascript',
      ].includes(contentType.toLowerCase())
        ? contentType
        : 'application/octet-stream';
    res.setHeader('Content-Type', safeContentType);
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buffer);
  }

  @ApiBearerAuth()
  @Get(':id/files')
  @ApiOperation({ summary: 'Lists trade deliveries and files with escrow lock status' })
  list(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.files.list(id, user);
  }

  @ApiBearerAuth()
  @Post(':id/files')
  @ApiOperation({ summary: 'Uploads a malware-scanned preview, final deliverable, or reference' })
  upload(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Body() dto: UploadTradeFileDto,
  ) {
    return this.files.upload(id, user, dto);
  }

  @ApiBearerAuth()
  @Post(':id/files/:fileId/download-url')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Issues a 60s signed download URL after verifying escrow lock & logging',
  })
  downloadUrl(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('fileId', ParseUUIDPipe) fileId: string,
    @CurrentUser() user: AuthUser,
    @Req() req: Request,
  ) {
    const ip = (req.headers['x-client-ip'] as string | undefined) ?? req.ip;
    const userAgent = req.headers['user-agent'];
    return this.files.createDownloadUrl(id, fileId, user, { ip, userAgent });
  }

  @ApiBearerAuth()
  @Get(':id/license.pdf')
  @ApiOperation({ summary: 'Downloads the signed PDF License Certificate with deliverable hashes' })
  async licensePdf(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ) {
    const { filename, pdf } = await this.files.buildLicenseCertificate(id, user);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(pdf);
  }
}
