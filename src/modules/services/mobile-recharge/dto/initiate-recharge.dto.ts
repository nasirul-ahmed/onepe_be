import { IsMobilePhone, IsNumber, IsOptional, IsPositive, IsString, IsUUID } from 'class-validator';

export class InitiateRechargeDto {
  @IsString()
  @IsMobilePhone('en-IN')
  mobileNumber: string;

  @IsString()
  operatorId: string;

  @IsString()
  @IsOptional()
  circleId?: string;

  /**
   * The only accepted source of the amount. The charged value is read from `mobile_plans` server-side —
   * an amount sent by the client is not trusted and is no longer part of this contract.
   */
  @IsUUID()
  planId: string;

  /**
   * The price in rupees the user saw and agreed to. Only ever compared with the plan's current price: if they differ,
   * nothing is charged and the user decides again (M11.9).
   */
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  expectedAmount: number;

  /**
   * Made by the app once per recharge the user confirms, and sent again unchanged on every retry. The same id always
   * leads to the same order, so a retry can't charge twice (M11.2).
   */
  @IsUUID()
  clientRequestId: string;
}
