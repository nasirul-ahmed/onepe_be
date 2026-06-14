import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsOptional, IsString } from 'class-validator';

export class UpdatePushTokenDto {
  @ApiProperty({ description: 'Push notification token' })
  @IsString()
  token: string;
}

export class UpdateDeviceInfoDto {
  @ApiProperty({ description: 'Operating system' })
  @IsString()
  os: string;

  @ApiProperty({ description: 'Browser information' })
  @IsString()
  browser: string;

  @ApiProperty({ description: 'Device type' })
  @IsString()
  deviceType: string;
}

export class UpdateNotificationSettingsDto {
  @ApiProperty({ description: 'Enable email notifications', required: false })
  @IsOptional()
  @IsBoolean()
  emailNotifications?: boolean;

  @ApiProperty({ description: 'Enable push notifications', required: false })
  @IsOptional()
  @IsBoolean()
  pushNotifications?: boolean;

  @ApiProperty({ description: 'Enable SMS notifications', required: false })
  @IsOptional()
  @IsBoolean()
  smsNotifications?: boolean;

  @ApiProperty({ description: 'Enable in-app notifications', required: false })
  @IsOptional()
  @IsBoolean()
  inAppNotifications?: boolean;

  @ApiProperty({ description: 'Enable transaction alerts', required: false })
  @IsOptional()
  @IsBoolean()
  transactionAlerts?: boolean;

  @ApiProperty({ description: 'Enable security alerts', required: false })
  @IsOptional()
  @IsBoolean()
  securityAlerts?: boolean;

  @ApiProperty({ description: 'Enable promotional alerts', required: false })
  @IsOptional()
  @IsBoolean()
  promotionalAlerts?: boolean;
}

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  firstName?: string;

  @IsOptional()
  @IsString()
  lastName?: string;

  @IsOptional()
  @IsEmail()
  email?: string;
}
