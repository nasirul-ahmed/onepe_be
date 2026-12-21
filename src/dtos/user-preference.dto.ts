import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsRecordOf } from '@shared/validators/is-record-of.validator';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, Length, ValidateNested } from 'class-validator';

export class NotificationPreferencesDto {
  @ApiProperty({ example: { push: true, sms: false } })
  @IsRecordOf('boolean')
  channels: Record<string, boolean>;

  @ApiProperty({ example: { promotional: false } })
  @IsRecordOf('boolean')
  categories: Record<string, boolean>;
}

export class UserContactDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiProperty({ example: '9876543210' })
  @IsString()
  @Length(10, 15)
  phone: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  operator?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  circle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isDue?: boolean;

  @ApiPropertyOptional({ description: 'ISO date string' })
  @IsOptional()
  @IsString()
  lastRechargedAt?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  timestamp?: number;
}

/** PATCH /user/preference. Unknown fields are rejected (route uses forbidNonWhitelisted). */
export class UpdateUserPreferenceDto {
  @ApiPropertyOptional({ example: 'en' })
  @IsOptional()
  @IsString()
  @Length(2, 2)
  preferredLanguage?: string;

  @ApiPropertyOptional({ example: 'INR' })
  @IsOptional()
  @IsString()
  @Length(3, 3)
  preferredCurrency?: string;

  @ApiPropertyOptional({ enum: ['light', 'dark'] })
  @IsOptional()
  @IsIn(['light', 'dark'])
  theme?: 'light' | 'dark';

  @ApiPropertyOptional({ type: NotificationPreferencesDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => NotificationPreferencesDto)
  notificationPreferences?: NotificationPreferencesDto;

  @ApiPropertyOptional({ type: [UserContactDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => UserContactDto)
  savedContacts?: UserContactDto[];
}

export class AddContactDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiProperty({ example: '9876543210' })
  @IsString()
  @Length(10, 15)
  phone: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  operator?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  circle?: string;
}

export class UpdateContactDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  operator?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  circle?: string;
}
