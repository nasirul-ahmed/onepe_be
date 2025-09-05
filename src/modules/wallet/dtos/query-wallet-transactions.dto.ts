import { PaginationRequestDto } from '@shared/dtos/pagination-request.dto';

export class GetWalletTransactionsQueryDto extends PaginationRequestDto {
  // Wallet transactions only need pagination, no additional filters for now
}
