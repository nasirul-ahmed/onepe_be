import { ApiPropertyOptional } from '@nestjs/swagger';
import { PaginationRequestDto } from '@shared/dtos/pagination-request.dto';
import { TransactionStatus, TransactionType } from '@shared/enums/transaction.enum';
import { IsDateString, IsEnum, IsOptional } from 'class-validator';

export class GetTransactionsQueryDto extends PaginationRequestDto {
  @ApiPropertyOptional({
    description: 'Filter by transaction type',
    enum: TransactionType,
    example: TransactionType.CREDIT,
  })
  @IsOptional()
  @IsEnum(TransactionType)
  readonly type?: TransactionType;

  @ApiPropertyOptional({
    description: 'Filter by transaction status',
    enum: TransactionStatus,
    example: TransactionStatus.COMPLETED,
  })
  @IsOptional()
  @IsEnum(TransactionStatus)
  readonly status?: TransactionStatus;

  @ApiPropertyOptional({
    description: 'Filter transactions from this date (ISO 8601 format)',
    type: String,
    format: 'date-time',
    example: '2024-01-01T00:00:00.000Z',
  })
  @IsOptional()
  @IsDateString()
  readonly startDate?: string;

  @ApiPropertyOptional({
    description: 'Filter transactions until this date (ISO 8601 format)',
    type: String,
    format: 'date-time',
    example: '2024-12-31T23:59:59.999Z',
  })
  @IsOptional()
  @IsDateString()
  readonly endDate?: string;
}

export class GetWalletTransactionsQueryDto extends PaginationRequestDto {
  // Wallet transactions only need pagination, no additional filters for now
}
