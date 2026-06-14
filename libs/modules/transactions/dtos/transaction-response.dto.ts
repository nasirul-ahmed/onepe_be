import { ApiProperty } from '@nestjs/swagger';
import { PaginatedResponseDto, PaginationMetaDto } from '@shared/dtos/pagination.dto';
import { Transaction } from '../../database/entities/transaction.entity';

export class TransactionPaginatedResponseDto extends PaginatedResponseDto<Transaction> {
  @ApiProperty({
    type: [Transaction],
    description: 'List of transactions',
  })
  data: Transaction[];

  @ApiProperty({
    type: PaginationMetaDto,
    description: 'Pagination metadata',
  })
  meta: PaginationMetaDto;
}
