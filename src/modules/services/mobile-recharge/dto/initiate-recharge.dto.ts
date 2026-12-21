import { IsMobilePhone, IsOptional, IsString, IsUUID } from 'class-validator';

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
}
