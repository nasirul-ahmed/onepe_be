import { MoneyOutcome, MoneyRecordKind } from '@modules/back-office/money-records.service';
import { LedgerEntryType } from '@modules/database/entities/wallet-ledger.entity';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentGateway } from '@shared/enums/payment.enum';
import { UserStatus } from '@shared/enums/user-enums';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

const IST_DATE = /^\d{4}-\d{2}-\d{2}$/;
const IST_DATE_MESSAGE = 'must be a date like 2026-12-25 (India time)';

/** Keyset pages: `limit` rows after `cursor` (the previous page's `nextCursor`). */
class CursorPageDto {
  @ApiPropertyOptional({ default: 50, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 50;

  @ApiPropertyOptional({ description: 'nextCursor from the previous page' })
  @IsOptional()
  @IsString()
  @MaxLength(512)
  cursor?: string;
}

class DateRangeDto extends CursorPageDto {
  @ApiPropertyOptional({ example: '2026-12-01', description: 'First IST day, inclusive' })
  @IsOptional()
  @Matches(IST_DATE, { message: `from ${IST_DATE_MESSAGE}` })
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-25', description: 'Last IST day, inclusive' })
  @IsOptional()
  @Matches(IST_DATE, { message: `to ${IST_DATE_MESSAGE}` })
  to?: string;
}

export class CmsSearchQueryDto {
  @ApiPropertyOptional({ example: '9876543210' })
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  q: string;
}

export class CmsCustomersQueryDto extends CursorPageDto {
  @ApiPropertyOptional({ enum: UserStatus })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @ApiPropertyOptional({ example: '9876543210' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;
}

export class CmsTransactionsQueryDto extends DateRangeDto {
  @ApiPropertyOptional({ enum: ['topup', 'recharge'] })
  @IsOptional()
  @IsIn(['topup', 'recharge'])
  kind?: MoneyRecordKind;

  @ApiPropertyOptional({ enum: MoneyOutcome })
  @IsOptional()
  @IsEnum(MoneyOutcome)
  outcome?: MoneyOutcome;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional({ enum: PaymentGateway })
  @IsOptional()
  @IsEnum(PaymentGateway)
  gateway?: PaymentGateway;

  @ApiPropertyOptional({ example: 'DEMO' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  provider?: string;

  @ApiPropertyOptional({ description: 'Rupees' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  minAmount?: number;

  @ApiPropertyOptional({ description: 'Rupees' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  maxAmount?: number;

  @ApiPropertyOptional({ description: 'Only top-ups flagged for review' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  flaggedOnly?: boolean;
}

export class CmsLedgerQueryDto extends DateRangeDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  userId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  walletId?: string;

  @ApiPropertyOptional({ enum: LedgerEntryType })
  @IsOptional()
  @IsEnum(LedgerEntryType)
  type?: LedgerEntryType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(255)
  reference?: string;
}

export class CmsCustomerActionDto {
  @ApiPropertyOptional({ example: 'Customer reported a lost phone (ticket 123)' })
  @IsString()
  @IsNotEmpty()
  @MinLength(5)
  @MaxLength(500)
  reason: string;
}

/** BO2: one IST day (daily report query, rebuild path). */
export class CmsDayDto {
  @ApiProperty({ example: '2026-12-24', description: 'IST day' })
  @Matches(IST_DATE, { message: `date ${IST_DATE_MESSAGE}` })
  date: string;
}
