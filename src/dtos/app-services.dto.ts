import { AppServiceType } from '@modules/database/entities/app-service';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  MinLength,
} from 'class-validator';

/** One item of POST /app-services/bulk (the body is an array of these). */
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
  isPopular?: boolean = false;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  priority?: number = 0;

  @ApiProperty({ example: '/recharge/mobile' })
  @IsString()
  @MinLength(2)
  route: string;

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
  displayOrder?: number = 0;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean = true;
}
