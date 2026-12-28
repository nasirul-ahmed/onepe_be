import { AppServiceType, SERVICE_SCREENS, ServiceScreen } from '@modules/database/entities/app-service';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

/**
 * One new service. No defaults here: the update DTO is made from this class and would set them on every small edit.
 * The database has the defaults.
 */
export class CreateAppServiceDto {
  @ApiProperty({ example: 'Mobile Recharge' })
  @IsString()
  @MinLength(2)
  name: string;

  @ApiProperty({ example: 'mobile-recharge' })
  @IsString()
  @MinLength(2)
  @Matches(/^[a-z0-9-]+$/, { message: 'slug may only contain lowercase letters, digits and hyphens' })
  slug: string;

  @ApiProperty({ enum: AppServiceType })
  @IsEnum(AppServiceType)
  type: AppServiceType;

  @ApiProperty()
  @IsString()
  @MinLength(2)
  category: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  icon?: string;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isPopular?: boolean;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  priority?: number;

  /** Which built-in screen the service opens. */
  @ApiProperty({ enum: SERVICE_SCREENS })
  @IsIn(SERVICE_SCREENS)
  screen: ServiceScreen;

  /** Which companies the bill payment screen lists. */
  @ApiPropertyOptional({ example: 'electricity' })
  @ValidateIf((service: CreateAppServiceDto) => service.screen === 'bill_payment' || service.billerCategory != null)
  @IsString()
  @Matches(/^[a-z0-9-]+$/, { message: 'billerCategory may only contain lowercase letters, digits and hyphens' })
  @MaxLength(32)
  billerCategory?: string | null;

  /** Only for older app versions. */
  @ApiPropertyOptional({ example: '/services/electricity' })
  @IsOptional()
  @IsString()
  @MinLength(2)
  route?: string;

  @ApiPropertyOptional({ nullable: true, minimum: 0, maximum: 100 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  discountPercentage?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsString()
  discountLabel?: string | null;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  keywords?: string[];

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  displayOrder?: number;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
