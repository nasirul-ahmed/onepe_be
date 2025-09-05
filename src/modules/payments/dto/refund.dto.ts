import { IsNumber, IsOptional, IsPositive, IsString, IsUUID } from 'class-validator';

export class RefundDto {
  @IsUUID()
  paymentId: string;

  @IsNumber()
  @IsPositive()
  amount: number;

  @IsString()
  @IsOptional()
  reason?: string;
}
