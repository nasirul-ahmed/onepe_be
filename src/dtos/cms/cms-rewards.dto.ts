import { RewardTrigger } from '@modules/database/entities/reward-campaign.entity';
import type { PrizeKind } from '@modules/database/entities/reward-prize.entity';
import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsDate,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { IST_DATE, IST_DATE_MESSAGE } from './cms-back-office.dto';

/** ₹1 crore: far above any real budget, and safe for the integer column. */
const MAX_BUDGET_PAISE = 1_000_000_000;
/** ₹1,000. A higher single prize is more likely a typing mistake (rupees and paise mixed up). */
const MAX_PRIZE_PAISE = 100_000;
const HTTPS = { protocols: ['https'], require_protocol: true };

export class RewardAccountPatchDto {
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_BUDGET_PAISE)
  lowBalancePaise?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_BUDGET_PAISE)
  yearlyLimitPaise?: number;
}

export class RewardReportDto {
  @Matches(IST_DATE, { message: `from ${IST_DATE_MESSAGE}` })
  from: string;

  @Matches(IST_DATE, { message: `to ${IST_DATE_MESSAGE}` })
  to: string;

  @IsOptional()
  @IsEnum(RewardTrigger)
  trigger?: RewardTrigger;
}

export class RewardTriggerParam {
  @IsEnum(RewardTrigger)
  trigger: RewardTrigger;
}

export class CampaignPatchDto {
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_PRIZE_PAISE)
  amountPaise?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_BUDGET_PAISE)
  minAmountPaise?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  monthlyLimitPerUser?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_BUDGET_PAISE)
  budgetPaise?: number;
}

export class PrizeDto {
  @IsIn(['cash', 'brand'])
  kind: PrizeKind;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_PRIZE_PAISE)
  amountPaise?: number;

  @IsString()
  @MinLength(3)
  @MaxLength(120)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  brandName?: string | null;

  @IsOptional()
  @IsUrl(HTTPS)
  @MaxLength(500)
  brandLogoUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  terms?: string | null;

  @IsOptional()
  @IsUrl(HTTPS)
  @MaxLength(500)
  redeemUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  sharedCode?: string | null;

  @IsOptional()
  @IsBoolean()
  usesUniqueCodes?: boolean;

  @IsOptional()
  @IsInt()
  @Min(1)
  maxCards?: number | null;

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  validUntil?: Date | null;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class PrizePatchDto extends PartialType(PrizeDto) {}

export class CouponCodesDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(5000)
  @IsString({ each: true })
  @MaxLength(64, { each: true })
  codes: string[];
}
