import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { PaginationRequestDto } from '@shared/dtos/pagination-request.dto';
import { IsBoolean, IsOptional, IsString, IsUUID, Matches, MaxLength } from 'class-validator';
import { CreateAppServiceDto } from '../app-services.dto';
import { AddSearchItemDto } from '../search.dto';

export class UpdateAppServiceDto extends PartialType(CreateAppServiceDto) {}

export class CmsBillersQueryDto {
  @ApiPropertyOptional({ example: 'electricity' })
  @IsOptional()
  @IsString()
  @MaxLength(32)
  category?: string;
}

export class SwitchBillerDto {
  @ApiProperty()
  @IsBoolean()
  isActive: boolean;
}

/** Search items have a caller-chosen id (the table's primary key is not generated). */
export class CreateSearchItemDto extends AddSearchItemDto {
  @ApiProperty({ example: 'mobile_recharge' })
  @IsString()
  @MaxLength(64)
  @Matches(/^[a-z0-9_-]+$/, { message: 'id may only contain lowercase letters, digits, _ and -' })
  id: string;
}

export class UpdateSearchItemDto extends PartialType(OmitType(CreateSearchItemDto, ['id'] as const)) {}

export class CmsAuditQueryDto extends PaginationRequestDto {
  @ApiPropertyOptional({ example: 'banner' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  entityType?: string;

  @ApiPropertyOptional({ example: 'banner.update' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  action?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  cmsUserId?: string;
}
