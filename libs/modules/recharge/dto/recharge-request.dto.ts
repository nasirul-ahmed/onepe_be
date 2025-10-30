import { Type } from 'class-transformer';
import { IsNotEmpty, IsNumber, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

export class RechargeRequestDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^[6-9]\d{9}$/, { message: 'Mobile number must be a valid 10-digit Indian mobile number' })
  mobileNumber: string;

  @IsString()
  @IsNotEmpty()
  operatorId: string;

  @IsString()
  @IsNotEmpty()
  circleId: string;

  @Type(() => Number)
  @IsNumber()
  @Min(10)
  @Max(10000)
  amount: number;

  @IsOptional()
  @IsString()
  planId?: string;
}

export class ValidateNumberDto {
  @IsString()
  @IsNotEmpty()
  @Matches(/^[6-9]\d{9}$/, { message: 'Mobile number must be a valid 10-digit Indian mobile number' })
  mobileNumber: string;

  @IsOptional()
  @IsString()
  operatorId?: string;
}

export class CheckStatusDto {
  @IsString()
  @IsNotEmpty()
  transactionId: string;
}
