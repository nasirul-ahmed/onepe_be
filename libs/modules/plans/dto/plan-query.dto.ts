import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsNumber, IsOptional, IsString, IsUUID } from 'class-validator';
import { PlanCategory, PlanType } from '../entities/plan.entity';

export class PlanQueryDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsUUID()
  operatorId?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsUUID()
  circleId?: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsEnum(PlanType)
  type?: PlanType;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsEnum(PlanCategory)
  category?: PlanCategory;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  minAmount?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsNumber()
  maxAmount?: number;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  search?: string;

  @ApiProperty({ required: false, default: 1 })
  @IsOptional()
  page?: number = 1;

  @ApiProperty({ required: false, default: 20 })
  @IsOptional()
  limit?: number = 20;
}
