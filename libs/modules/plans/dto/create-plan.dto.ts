import { PlanCategory, PlanType } from '@modules/database/entities/plan.entity';
import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString, IsUUID } from 'class-validator';

export class CreatePlanDto {
  @ApiProperty()
  @IsUUID()
  operatorId: string;

  @ApiProperty()
  @IsUUID()
  circleId: string;

  @ApiProperty()
  @IsNumber()
  amount: number;

  @ApiProperty()
  @IsString()
  description: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  validity?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  benefits?: any;

  @ApiProperty({ enum: PlanType, default: PlanType.PREPAID })
  @IsOptional()
  @IsEnum(PlanType)
  type?: PlanType;

  @ApiProperty({ enum: PlanCategory, default: PlanCategory.TOPUP })
  @IsOptional()
  @IsEnum(PlanCategory)
  category?: PlanCategory;

  @ApiProperty({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiProperty({ required: false })
  @IsOptional()
  metadata?: any;
}
