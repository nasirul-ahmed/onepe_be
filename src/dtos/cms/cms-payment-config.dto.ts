import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { IsBoolean, IsEnum, IsInt, IsObject, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class UpdatePaymentGatewayDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ example: 'Cashfree' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  displayName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  sortOrder?: number;

  @ApiPropertyOptional({ enum: PaymentGateway, description: 'Required when switching off the default gateway' })
  @IsOptional()
  @IsEnum(PaymentGateway)
  newDefault?: PaymentGateway;
}

/** The config document itself is checked by validateGatewayConfig, not here, so it can report every issue by path. */
export class PaymentGatewayConfigDto {
  @ApiProperty({
    example: { version: 1, limits: { minAmountPaise: 100, maxAmountPaise: 5000000 }, checkout: { paymentMethods: [] } },
  })
  @IsObject()
  config: Record<string, unknown>;
}

export class UpdateRechargeProviderDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ example: 'Demo provider' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  displayName?: string;

  @ApiPropertyOptional({ description: 'Lower runs first' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  priority?: number;
}
