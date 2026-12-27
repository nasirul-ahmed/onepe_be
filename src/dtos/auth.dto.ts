import { ApiProperty } from '@nestjs/swagger';
import { OtpType } from '@shared/enums/otp-type.enum';
import { IsEnum, IsOptional, IsString, Length, Matches } from 'class-validator';

/** Indian mobiles only, in one spelling: a code sent abroad costs far more, and `+91 98…` must not dodge the limits. */
const INDIAN_MOBILE = /^\+91[6-9]\d{9}$/;
const INDIAN_MOBILE_MESSAGE = 'phone must be an Indian mobile number like +919876543210';

export class RequestOtpDto {
  @ApiProperty({ example: '+919876543210' })
  @Matches(INDIAN_MOBILE, { message: INDIAN_MOBILE_MESSAGE })
  phone: string;

  @ApiProperty({ example: 'LOGIN' })
  @IsString()
  type: OtpType;
}

export class VerifyOtpDto {
  @ApiProperty({ example: '+919876543210' })
  @Matches(INDIAN_MOBILE, { message: INDIAN_MOBILE_MESSAGE })
  phone: string;

  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(6, 6)
  otp: string;

  // Optional for client compatibility: the verify body was never validated before.
  @ApiProperty({ enum: OtpType, required: false })
  @IsOptional()
  @IsEnum(OtpType)
  type?: OtpType;
}

/** POST /auth/refresh. Web clients send nothing (the httpOnly cookie is used); native clients may send the token. */
export class RefreshTokenDto {
  @ApiProperty({
    required: false,
    description: 'Refresh token, for native clients (X-Client-Platform: android|ios) that cannot hold cookies',
  })
  @IsString()
  @IsOptional()
  refreshToken?: string;
}

export class AuthResponseDto {
  @ApiProperty()
  access_token: string;

  @ApiProperty()
  user: {
    id: string;
    email?: string;
    phone: string;
    firstName?: string;
    lastName?: string;
    role: string;
  };
}

export class LogoutResponseDto {
  @ApiProperty()
  success: boolean;

  @ApiProperty()
  message: string;
}

export class SessionInfoDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  deviceInfo: string;

  @ApiProperty()
  lastActivity: Date;

  @ApiProperty()
  isCurrentSession: boolean;
}
