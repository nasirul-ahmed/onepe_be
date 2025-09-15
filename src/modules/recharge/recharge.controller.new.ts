import { Body, Controller, Get, HttpCode, HttpStatus, Post, Request, UseGuards, ValidationPipe } from '@nestjs/common';
import { UserAuthGuard } from '../../shared/guards/user-auth.guard';
import { CheckStatusDto, RechargeRequestDto, ValidateNumberDto } from './dto/recharge-request.dto';
import {
  NumberValidationResponseDto,
  RechargeResponseDto,
  RechargeStatusResponseDto,
} from './dto/recharge-response.dto';
import { RechargeService } from './recharge.service';

@Controller('recharge')
@UseGuards(UserAuthGuard)
export class RechargeController {
  constructor(private readonly rechargeService: RechargeService) {}

  /**
   * Validate mobile number and get operator details
   */
  @Post('validate-number')
  @HttpCode(HttpStatus.OK)
  async validateMobileNumber(@Body(ValidationPipe) dto: ValidateNumberDto): Promise<NumberValidationResponseDto> {
    return this.rechargeService.validateMobileNumber(dto);
  }

  /**
   * Process mobile recharge
   */
  @Post('process')
  @HttpCode(HttpStatus.OK)
  async processRecharge(@Body(ValidationPipe) dto: RechargeRequestDto, @Request() req): Promise<RechargeResponseDto> {
    return this.rechargeService.processRecharge(dto, req.user);
  }

  /**
   * Check recharge status
   */
  @Post('status')
  @HttpCode(HttpStatus.OK)
  async checkRechargeStatus(@Body(ValidationPipe) dto: CheckStatusDto): Promise<RechargeStatusResponseDto> {
    return this.rechargeService.checkRechargeStatus(dto);
  }

  /**
   * Get supported operators
   */
  @Get('operators')
  async getSupportedOperators(): Promise<any[]> {
    return this.rechargeService.getSupportedOperators();
  }
}
