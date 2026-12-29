import { MAX_LISTED_ROWS, type PageRequest } from '@modules/back-office/back-office-sql';
import { MoneyOutcome, MoneyRecordKind } from '@modules/back-office/money-records.service';
import {
  MONEY_ACTION_KINDS,
  MoneyActionKind,
  MoneyActionStatus,
  RECHARGE_ACTION_KINDS,
  REWARD_ACCOUNT_ACTION_KINDS,
} from '@modules/database/entities/cms-money-action.entity';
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
  ValidateIf,
} from 'class-validator';

export const IST_DATE = /^\d{4}-\d{2}-\d{2}$/;
export const IST_DATE_MESSAGE = 'must be a date like 2026-12-25 (India time)';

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

/** Long lists can also be opened by page number. `page` wins over `cursor`. */
export class NumberedPageDto extends CursorPageDto {
  @ApiPropertyOptional({ description: 'Page number from 1; the answer then has the total instead of nextCursor' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_LISTED_ROWS)
  page?: number;

  @ApiPropertyOptional({ description: 'asOf from page 1, so rows added since do not shift the later pages' })
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/, { message: 'asOf must be a UTC time' })
  asOf?: string;
}

class DateRangeDto extends NumberedPageDto {
  @ApiPropertyOptional({ example: '2026-12-01', description: 'First IST day, inclusive' })
  @IsOptional()
  @Matches(IST_DATE, { message: `from ${IST_DATE_MESSAGE}` })
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-25', description: 'Last IST day, inclusive' })
  @IsOptional()
  @Matches(IST_DATE, { message: `to ${IST_DATE_MESSAGE}` })
  to?: string;
}

/** Set when the caller asked for a numbered page. */
export function pageRequest({ page, limit, asOf }: NumberedPageDto): PageRequest | undefined {
  return page ? { page, limit, asOf } : undefined;
}

export class CmsSearchQueryDto {
  @ApiPropertyOptional({ example: '9876543210' })
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  q: string;
}

export class CmsCustomersQueryDto extends NumberedPageDto {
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

// ── BO3: money actions, work queues, owner alerts ──

/** ₹1 crore in one movement: a larger amount is more likely a typing mistake. */
const MAX_REWARD_ACCOUNT_PAISE = 1_000_000_000;
const isAbout = (kinds: readonly string[]) => (dto: CmsMoneyActionRequestDto) => kinds.includes(dto.kind);

export class CmsMoneyActionRequestDto {
  @ApiProperty({ enum: MONEY_ACTION_KINDS })
  @IsIn(MONEY_ACTION_KINDS)
  kind: MoneyActionKind;

  @ApiPropertyOptional({ example: 'SO_6f1c…', description: 'Recharges only: the service order id' })
  @ValidateIf(isAbout(RECHARGE_ACTION_KINDS))
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  targetId?: string;

  @ApiPropertyOptional({ description: 'Rewards account only: the amount in paise' })
  @ValidateIf(isAbout(REWARD_ACCOUNT_ACTION_KINDS))
  @IsInt()
  @Min(1)
  @Max(MAX_REWARD_ACCOUNT_PAISE)
  amountPaise?: number;

  @ApiPropertyOptional({ example: 'UTR 4123…', description: 'Rewards account only: required when adding money' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  bankReference?: string;

  @ApiProperty({ example: 'Provider portal shows FAILED for ref DEMO-123 (screenshot in ticket 456)' })
  @IsString()
  @MinLength(10)
  @MaxLength(1000)
  reason: string;

  @ApiPropertyOptional({ example: 'TICKET-456' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  ticketRef?: string;

  @ApiPropertyOptional({ description: "Forced success only: the provider's reference, if the order lacks one" })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  providerReferenceId?: string;

  @ApiProperty({ description: 'Chosen by the client when the form opens; repeating it returns the same request' })
  @IsString()
  @Matches(/^[A-Za-z0-9-]{8,64}$/, { message: 'requestKey must be 8–64 letters, digits or dashes' })
  requestKey: string;
}

export class CmsMoneyActionDecisionDto {
  @ApiPropertyOptional({ example: 'Checked the provider portal: FAILED' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CmsMoneyActionRejectDto {
  @ApiProperty({ example: 'Provider shows SUCCESS, not failed' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  note: string;
}

const MONEY_ACTION_STATUSES = ['pending_approval', 'executed', 'rejected', 'cancelled', 'expired', 'failed'] as const;

export class CmsMoneyActionsQueryDto extends CursorPageDto {
  @ApiPropertyOptional({ enum: MONEY_ACTION_STATUSES })
  @IsOptional()
  @IsIn(MONEY_ACTION_STATUSES)
  status?: MoneyActionStatus;

  @ApiPropertyOptional({ description: 'Only requests made by the signed-in CMS user' })
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  mine?: boolean;

  @ApiPropertyOptional({ description: 'Requests on one recharge, or `main` for the rewards account' })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  targetId?: string;
}

export class CmsFlaggedTopupsQueryDto extends CursorPageDto {
  @ApiPropertyOptional({ enum: ['open', 'reviewed'], default: 'open' })
  @IsOptional()
  @IsIn(['open', 'reviewed'])
  state?: 'open' | 'reviewed';
}

export class CmsTopupReviewDto {
  @ApiProperty({ example: 'Gateway dashboard confirms ₹500 paid; the mismatch was a test order' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  note: string;
}

export class CmsAlertsQueryDto extends CursorPageDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(({ value }) => value === true || value === 'true')
  @IsBoolean()
  unseenOnly?: boolean;
}

// ── BO4: daily bank check ──

/** Up to ₹10,000 crore in paise: far above any real balance, well inside JS safe integers. */
const MAX_BANK_PAISE = 1e15;

export class CmsBankCheckRecordDto {
  @ApiProperty({ example: '2026-12-25', description: 'IST day whose closing balance this is' })
  @Matches(IST_DATE, { message: `date ${IST_DATE_MESSAGE}` })
  date: string;

  @ApiProperty({ description: "The company account's closing balance that day, in paise" })
  @IsInt()
  @Min(0)
  @Max(MAX_BANK_PAISE)
  bankClosingPaise: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional({ description: 'Required (10+ characters) when the account does not cover what users are owed' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  explanation?: string;
}

export class CmsBankCheckCorrectDto {
  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(MAX_BANK_PAISE)
  bankClosingPaise: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  explanation?: string;

  @ApiProperty({ description: 'Why the entry is being corrected' })
  @IsString()
  @MinLength(10)
  @MaxLength(500)
  reason: string;
}

// ── M11.9: plan price alerts ──

export class CmsPlanPriceAlertsQueryDto extends CursorPageDto {
  @ApiPropertyOptional({ enum: ['open', 'reviewed'], default: 'open' })
  @IsOptional()
  @IsIn(['open', 'reviewed'])
  state?: 'open' | 'reviewed';
}

export class CmsPlanPriceAlertReviewDto {
  @ApiProperty({ example: 'Checked with the operator: the new price is right.' })
  @IsString()
  @MinLength(5)
  @MaxLength(500)
  note: string;
}

export class CmsPlanVisibilityDto {
  @ApiProperty({ description: 'true stops selling the plan; false sells it again' })
  @IsBoolean()
  hidden: boolean;
}
