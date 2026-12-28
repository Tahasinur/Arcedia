import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { verify } from '@node-rs/argon2';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { createHash } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { CurrentUser, Internal, type AuthUser } from '@arcedia/service-kit';
import { AuditService, type RequestMeta } from '../audit/audit.service.js';
import { CONFIG, type IdentityConfig } from '../config.js';
import { hashPassword } from '../auth/auth.service.js';
import { LoginThrottleService } from '../auth/login-throttle.service.js';
import { TokensService } from '../auth/tokens.service.js';
import { TotpService } from '../auth/totp.service.js';
import { DB, type Database } from '../db/database.module.js';
import { users } from '../db/schema.js';
import { Meta } from '../request-meta.js';

const AVATAR_HOSTS = ['res.cloudinary.com', 'lh3.googleusercontent.com'];
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

class UpdateProfileDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  name?: string;

  @ApiPropertyOptional({ enum: ['es', 'en'] })
  @IsOptional()
  @IsIn(['es', 'en'])
  locale?: string;

  @ApiPropertyOptional({ enum: ['BDT', 'USD'] })
  @IsOptional()
  @IsIn(['BDT', 'USD'])
  currency?: string;

  /** A photo uploaded to our Cloudinary (or the Google one); null removes it. */
  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @ValidateIf((_, value) => value !== null)
  @IsUrl({ protocols: ['https'], require_protocol: true, host_whitelist: AVATAR_HOSTS })
  @MaxLength(500)
  avatarUrl?: string | null;
}

class ChangePasswordDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  currentPassword?: string;

  @ApiProperty()
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,72}$/)
  newPassword: string;

  @ApiPropertyOptional({
    description:
      '6-digit TOTP code required when 2FA is enabled or setting password on OAuth account',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/)
  totpCode?: string;
}

class LookupUsersDto {
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  ids: string[];
}

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  private readonly cloudinary?: { cloudName: string; apiKey: string; apiSecret: string };

  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CONFIG) config: IdentityConfig,
    private readonly tokens: TokensService,
    private readonly audit: AuditService,
    private readonly totp: TotpService,
    private readonly throttle: LoginThrottleService,
  ) {
    const match = config.cloudinaryUrl?.match(/^cloudinary:\/\/(\d+):([^@]+)@(.+)$/);
    if (match) this.cloudinary = { apiKey: match[1], apiSecret: match[2], cloudName: match[3] };
  }

  private async load(id: string) {
    const [user] = await this.db.select().from(users).where(eq(users.id, id));
    if (!user) throw new NotFoundException();
    return user;
  }

  @Get('me')
  async me(@CurrentUser() current: AuthUser) {
    return this.tokens.publicUser(await this.load(current.sub));
  }

  @Patch('me')
  async update(@CurrentUser() current: AuthUser, @Body() dto: UpdateProfileDto) {
    const cloud = dto.avatarUrl && new URL(dto.avatarUrl);
    if (
      cloud &&
      cloud.hostname === 'res.cloudinary.com' &&
      (!this.cloudinary || !cloud.pathname.startsWith(`/${this.cloudinary.cloudName}/`))
    ) {
      throw new BadRequestException('The photo must be uploaded to Arcedia');
    }
    const [user] = await this.db
      .update(users)
      .set({ ...dto, updatedAt: new Date() })
      .where(eq(users.id, current.sub))
      .returning();
    return this.tokens.publicUser(user);
  }

  /**
   * Signed direct upload: the browser sends the photo straight to Cloudinary, which stores it
   * as `arcedia/avatars/<user id>` (a new photo replaces the old one).
   */
  @Post('me/avatar/signature')
  @HttpCode(200)
  avatarSignature(@CurrentUser() current: AuthUser) {
    if (!this.cloudinary) throw new ServiceUnavailableException('Photo uploads are not configured');
    // Part of the signature, so the browser cannot upload other types or keep a huge picture.
    const params = {
      allowed_formats: 'jpg,png,webp',
      folder: 'arcedia/avatars',
      overwrite: 'true',
      public_id: current.sub,
      timestamp: String(Math.round(Date.now() / 1000)),
      transformation: 'c_limit,h_1024,w_1024',
    };
    // Cloudinary's signature: sha1 of the sorted parameters followed by the API secret.
    const payload = Object.entries(params)
      .map(([k, v]) => `${k}=${v}`)
      .join('&');
    return {
      url: `https://api.cloudinary.com/v1_1/${this.cloudinary.cloudName}/image/upload`,
      apiKey: this.cloudinary.apiKey,
      ...params,
      signature: createHash('sha1')
        .update(payload + this.cloudinary.apiSecret)
        .digest('hex'),
    };
  }

  @Post('me/password')
  @HttpCode(204)
  async changePassword(
    @CurrentUser() current: AuthUser,
    @Body() dto: ChangePasswordDto,
    @Meta() meta: RequestMeta,
  ) {
    const user = await this.load(current.sub);
    if (!user.passwordHash) {
      throw new ForbiddenException(
        'Google-linked accounts sign in with Google and cannot set a password directly',
      );
    }
    if (!dto.currentPassword || !(await verify(user.passwordHash, dto.currentPassword))) {
      throw new BadRequestException('Current password is wrong');
    }
    if (user.totpEnabled && user.totpSecret) {
      if (!dto.totpCode) {
        throw new BadRequestException('Two-factor verification code is required');
      }
      await this.throttle.spendCodeAttempt(user.id);
      const step = await this.totp.verifyStep(user.totpSecret, dto.totpCode);
      if (step === null || !(await this.throttle.consumeTotpStep(user.id, step))) {
        throw new BadRequestException('Invalid verification code');
      }
      await this.throttle.resetCodeAttempts(user.id);
    }
    await this.db
      .update(users)
      .set({ passwordHash: await hashPassword(dto.newPassword), updatedAt: new Date() })
      .where(eq(users.id, user.id));
    // Changing the password signs out every other device.
    await this.tokens.revokeAll(user.id);
    await this.audit.record('password_changed', user.id, meta);
  }

  @Get('me/sessions')
  sessions(@CurrentUser() current: AuthUser) {
    return this.tokens.sessions(current.sub);
  }

  @Delete('me/sessions/:familyId')
  @HttpCode(204)
  async revoke(
    @CurrentUser() current: AuthUser,
    @Param('familyId', ParseUUIDPipe) familyId: string,
    @Meta() meta: RequestMeta,
  ) {
    await this.tokens.revokeSession(current.sub, familyId);
    await this.audit.record('session_revoked', current.sub, meta, { familyId });
  }

  @Get('me/security-log')
  securityLog(@CurrentUser() current: AuthUser) {
    return this.audit.list({ userId: current.sub }, 30);
  }

  /** Contact details for other services (notifications, orders). */
  @Internal()
  @Post('internal/lookup')
  @HttpCode(200)
  async lookup(@Body() body: LookupUsersDto) {
    if (body.ids.length === 0) return [];
    return this.db
      .select({ id: users.id, email: users.email, name: users.name, locale: users.locale })
      .from(users)
      .where(inArray(users.id, body.ids));
  }
}
