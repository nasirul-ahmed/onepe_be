import { ApiProperty } from '@nestjs/swagger';
import { BannerEventType, BannerPosition, BannerType } from '@shared/enums/banner.enum';
import { Type } from 'class-transformer';
import { IsBoolean, IsDate, IsEnum, IsJSON, IsNumber, IsOptional, IsString, ValidateNested } from 'class-validator';

export class BannerEventDto {
  @ApiProperty({ enum: BannerEventType })
  @IsEnum(BannerEventType)
  type: BannerEventType;

  @ApiProperty()
  @IsString()
  action: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsJSON()
  metadata?: any;
}

export class CreateBannerDto {
  @ApiProperty()
  @IsString()
  name: string;

  @ApiProperty({ enum: BannerType, default: BannerType.MIXED })
  @IsOptional()
  @IsEnum(BannerType)
  type?: BannerType;

  @ApiProperty({ enum: BannerPosition, default: BannerPosition.TOP })
  @IsOptional()
  @IsEnum(BannerPosition)
  position?: BannerPosition;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  imageUrl?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  videoUrl?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  header?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  body?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  middleText?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  ctaText?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  ctaUrl?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  backgroundColor?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  textColor?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  fontFamily?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  fontSize?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  fontWeight?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  borderRadius?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  borderColor?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  borderWidth?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsJSON()
  styles?: any;

  @ApiProperty({ type: [BannerEventDto], required: false })
  @IsOptional()
  @ValidateNested({ each: true })
  @Type(() => BannerEventDto)
  events?: BannerEventDto[];

  @ApiProperty({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiProperty({ default: 0 })
  @IsOptional()
  @IsNumber()
  priority?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsDate()
  startDate?: Date;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsDate()
  endDate?: Date;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  createdBy?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  updatedBy?: string;
}

export class UpdateBannerDto extends CreateBannerDto {}
