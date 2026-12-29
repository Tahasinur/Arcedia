import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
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

const STRONG = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).{8,72}$/;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class RegisterDto {
  @ApiProperty({ example: 'ana@example.com' })
  @IsEmail()
  @MaxLength(254)
  email: string;

  @ApiProperty({ example: 'Secreta123', description: '8+ chars with upper, lower and a digit' })
  @Matches(STRONG, {
    message: 'password must have 8+ characters, upper and lower case and a digit',
  })
  password: string;

  @ApiProperty({ example: 'Ana Ruiz' })
  @Transform(trim)
  @IsString()
  @Length(2, 120)
  name: string;

  @ApiPropertyOptional({ enum: ['es', 'en'] })
  @IsOptional()
  @IsIn(['es', 'en'])
  locale?: 'es' | 'en';
}

export class LoginDto {
  @ApiProperty({ example: 'maya@arcedia.dev' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: 'Secreta123' })
  @IsString()
  @MaxLength(200)
  password: string;
}

export class MfaLoginDto {
  @ApiProperty()
  @IsString()
  mfaToken: string;

  @ApiProperty({ description: '6-digit TOTP code or a recovery code (xxxx-xxxx)' })
  @IsString()
  @Length(6, 9)
  code: string;
}

export class RefreshDto {
  @ApiProperty()
  @IsString()
  @Length(20, 200)
  refreshToken: string;
}

export class GoogleUrlDto {
  @ApiProperty()
  @IsUrl({ require_tld: false })
  redirectUri: string;

  @ApiProperty()
  @IsString()
  @Length(8, 200)
  state: string;

  @ApiProperty({ description: 'PKCE S256 code_challenge (RFC 7636)' })
  @IsString()
  @Length(43, 128)
  @Matches(/^[A-Za-z0-9\-._~]+$/)
  codeChallenge: string;
}

export class GoogleCallbackDto {
  @ApiProperty()
  @IsString()
  code: string;

  @ApiProperty()
  @IsUrl({ require_tld: false })
  redirectUri: string;

  @ApiProperty({ description: 'PKCE code_verifier matching the authorization request' })
  @IsString()
  @Length(43, 128)
  @Matches(/^[A-Za-z0-9\-._~]+$/)
  codeVerifier: string;
}

export class DemoLoginDto {
  @ApiProperty({ enum: ['buyer', 'seller', 'admin'] })
  @IsIn(['buyer', 'seller', 'admin'])
  role: 'buyer' | 'seller' | 'admin';
}

export class TotpCodeDto {
  @ApiProperty({ example: '123456' })
  @Matches(/^\d{6}$/)
  code: string;
}

export class DisableTotpDto {
  @ApiProperty({
    example: '123456',
    description: '6-digit TOTP code or a recovery code (xxxx-xxxx)',
  })
  @IsString()
  @Length(6, 9)
  code: string;

  @ApiPropertyOptional({
    description: 'Current account password (required for password-authenticated accounts)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  password?: string;
}
