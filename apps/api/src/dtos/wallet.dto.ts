import { Currency } from '@shared/enums/wallet.enum';

export class ReserveDto {
  userId: string;
  amount: number;
  transactionId: string;
  description?: string;
}

export interface InitiateTopupResponseDto {
  topupId?: string;
  gateway?: string;
  key?: string;
  gatewayOrderId?: string;
  amount?: number;
  currency?: Currency;
  paymentSessionId?: string;
}
