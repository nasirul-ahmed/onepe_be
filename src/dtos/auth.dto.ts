import { ApiProperty } from '@nestjs/swagger';
import { OtpType } from '@shared/enums/otp-type.enum';
import { IsOptional, IsPhoneNumber, IsString, Length } from 'class-validator';

export class RequestOtpDto {
  @ApiProperty({ example: '+1234567890' })
  @IsString()
  @IsPhoneNumber()
  phone: string;

  @ApiProperty({ example: 'LOGIN' })
  @IsString()
  type: OtpType;

}

export class VerifyOtpDto {
  @ApiProperty({ example: '+1234567890' })
  @IsString()
  @IsPhoneNumber()
  phone: string;

  @ApiProperty({ example: '123456' })
  @IsString()
  @Length(6, 6)
  otp: string;
}

export class RefreshTokenDto {
  @ApiProperty({ required: false })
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
