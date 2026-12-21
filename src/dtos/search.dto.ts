import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsArray, IsIn, IsInt, IsNotEmpty, IsOptional, IsString, Min } from 'class-validator';

export class AddSearchItemDto {
  @ApiProperty({ example: 'Mobile Recharge' })
  @IsString()
  @IsNotEmpty()
  title: string;

  @ApiProperty({ enum: ['service', 'bill', 'offer'] })
  @IsIn(['service', 'bill', 'offer'])
  type: 'service' | 'bill' | 'offer';

  @ApiProperty({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  keywords: string[];

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  category: string;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  priority?: number;

  @ApiProperty({ example: '/recharge/mobile' })
  @IsString()
  @IsNotEmpty()
  route: string;
}
