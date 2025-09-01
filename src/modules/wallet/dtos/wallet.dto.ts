import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, IsOptional, IsString, Length, Min } from 'class-validator';

export class SetPinDto {
  @ApiProperty({ description: '4-digit PIN', example: '1234' })
  @IsString()
  @Length(4, 4, { message: 'PIN must be 4 digits' })
  pin: string;
}

export class TransferDto {
  @ApiProperty({ description: 'Receiver user ID' })
  @IsString()
  receiverId: string;

  @ApiProperty({ description: 'Amount to transfer' })
  @IsNumber()
  @Min(1, { message: 'Amount must be at least 1' })
  amount: number;

  @ApiProperty({ description: 'Wallet PIN' })
  @IsString()
  @Length(4, 4, { message: 'PIN must be 4 digits' })
  pin: string;

  @ApiProperty({ description: 'Transfer description', required: false })
  @IsOptional()
  @IsString()
  description?: string;
}
