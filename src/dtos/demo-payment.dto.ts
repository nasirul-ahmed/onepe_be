import type { DemoPaymentOutcome } from '@modules/payments/providers/demo.provider';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

/** POST /demo/payments/:gatewayOrderId/complete. Dev-only; see docs/m5-demo-payments.md. */
export class CompleteDemoPaymentDto {
  @ApiProperty({ enum: ['success', 'failed', 'pending'] })
  @IsIn(['success', 'failed', 'pending'])
  outcome: DemoPaymentOutcome;

  @ApiPropertyOptional({ description: 'Deliver the webhook after this many ms (answers 202 at once).', maximum: 30000 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(30000)
  delayMs?: number;

  @ApiPropertyOptional({ description: 'Deliver the same event twice (same event id) to show deduplication.' })
  @IsOptional()
  @IsBoolean()
  duplicate?: boolean;

  @ApiPropertyOptional({ description: 'Corrupt the signature to show the webhook is rejected.' })
  @IsOptional()
  @IsBoolean()
  tamperSignature?: boolean;
}
