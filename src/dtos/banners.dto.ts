import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { PaginationRequestDto } from '@shared/dtos/pagination-request.dto';
import { AvailableBannerComponents, BannerPosition } from '@shared/enums/banner.enum';
import { IsRecordOf } from '@shared/validators/is-record-of.validator';
import { Transform, Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class BannerEventDto {
  @ApiProperty({ example: 'navigate' })
  @IsString()
  @IsNotEmpty()
  type: string;

  @ApiProperty({ example: '/offers' })
  @IsString()
  @IsNotEmpty()
  action: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  metadata?: Record<string, unknown>;
}

// Server-driven UI contract. `props` is validated per component later, so it is not typed here.
// `props` is declared only in the two subclasses: class-validator merges a parent's decorators
// into subclasses, so an @IsOptional() here would make it optional on create too.
class BannerDataBaseDto {
  @ApiPropertyOptional({ example: { backgroundColor: '#fff' } })
  @IsOptional()
  @IsRecordOf('string')
  styles?: Record<string, string>;

  @ApiPropertyOptional({ type: [BannerEventDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => BannerEventDto)
  events?: BannerEventDto[];
}

export class BannerDataDto extends BannerDataBaseDto {
  @ApiPropertyOptional({ description: 'Component props (shape depends on the component)' })
  @IsOptional()
  @IsObject()
  props?: Record<string, unknown>;
}

export class CreateBannerDataDto extends BannerDataBaseDto {
  @ApiProperty({ description: 'Component props (required when creating)' })
  @IsNotEmpty({ message: 'props is required inside data' })
  @IsObject()
  props: Record<string, unknown>;
}

export class CreateBannerDto {
  // Validated for client compatibility; the banners table has no name column, so it is not stored.
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  name: string;

  @ApiProperty({ enum: AvailableBannerComponents })
  @IsEnum(AvailableBannerComponents)
  component: AvailableBannerComponents;

  @ApiPropertyOptional({ minimum: 1 })
  @IsOptional()
  @IsNumber()
  @Min(1)
  version?: number;

  @ApiPropertyOptional({ enum: BannerPosition })
  @IsOptional()
  @IsEnum(BannerPosition)
  position?: BannerPosition;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  priority?: number;

  @ApiProperty({ type: CreateBannerDataDto })
  @ValidateNested()
  @Type(() => CreateBannerDataDto)
  data: CreateBannerDataDto;
}

export class UpdateBannerDto extends PartialType(OmitType(CreateBannerDto, ['data'] as const)) {
  @ApiPropertyOptional({ type: BannerDataDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => BannerDataDto)
  data?: BannerDataDto;
}

export class BannerListQueryDto extends PaginationRequestDto {
  @ApiPropertyOptional({ enum: ['true', 'false'] })
  @IsOptional()
  @Transform(({ value }) => (value === 'true' ? true : value === 'false' ? false : value))
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  type?: string;

  @ApiPropertyOptional({ enum: BannerPosition })
  @IsOptional()
  @IsEnum(BannerPosition)
  position?: BannerPosition;
}
