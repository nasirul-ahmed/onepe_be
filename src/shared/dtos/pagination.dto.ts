import { ApiProperty } from '@nestjs/swagger';

export class PaginationMetaDto {
  @ApiProperty({ description: 'Current page number' })
  page: number;

  @ApiProperty({ description: 'Number of items per page' })
  limit: number;

  @ApiProperty({ description: 'Total number of items' })
  total?: number;

  @ApiProperty({ description: 'Total number of pages' })
  pages?: number;

  @ApiProperty({ description: 'Has previous page', example: false })
  hasPrevious?: boolean;

  @ApiProperty({ description: 'Has next page', example: true })
  hasNext?: boolean;
}

export class PaginatedResponseDto<T> {
  @ApiProperty({ description: 'List of items' })
  data: T[];

  @ApiProperty({ type: PaginationMetaDto, description: 'Pagination metadata' })
  meta: PaginationMetaDto;
}
