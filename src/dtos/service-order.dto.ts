import { ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationRequestDto } from '@shared/dtos/pagination-request.dto';
import { Type } from 'class-transformer';
import { IsOptional, IsPositive, IsString, Max, Min } from 'class-validator';

/** GET /service-orders. Keeps the route's previous default page size of 20. */
export class ServiceOrderHistoryQueryDto extends PaginationRequestDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 100, default: 20 })
  @Type(() => Number)
  @IsOptional()
  @IsPositive()
  @Min(1)
  @Max(100)
  readonly limit: number = 20;

  @ApiPropertyOptional({ description: 'Accepted but not applied yet' })
  @IsOptional()
  @IsString()
  serviceType?: string;
}
