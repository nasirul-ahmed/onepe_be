import { IsMobilePhone, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class InitiateRechargeDto {
  @IsString()
  @IsMobilePhone('en-IN')
  mobileNumber: string;

  @IsString()
  operatorId: string;

  @IsString()
  @IsOptional()
  circleId?: string;

  @IsString()
  @IsOptional()
  planId?: string;

  @IsNumber()
  @Min(1)
  amount: number;
}
