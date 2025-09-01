import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '@shared/decorators/public.decorator';
import { RateLimit, RateLimitGuard } from '@shared/guards/rate-limit.guard';
import { SecurityGuard } from '@shared/guards/security.guard';
import { AuthService } from './auth.service';
import { RequestOtpDto, VerifyOtpDto } from './dtos/login.dto';

@ApiTags('Authentication')
@UseGuards(SecurityGuard, RateLimitGuard)
@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Public()
  @RateLimit({ limit: 5, ttl: 300 }) // Use config values in real implementation
  @Post('mobile/request-otp')
  @ApiOperation({ summary: 'Request OTP for mobile login' })
  async requestOTP(@Body() requestOtpDto: RequestOtpDto) {
    return this.authService.requestMobileOTP(requestOtpDto);
  }

  @Public()
  @RateLimit({ limit: 3, ttl: 300 }) // Use config values in real implementation
  @ApiOperation({ summary: 'Verify OTP and login' })
  @Post('mobile/verify-otp')
  async verifyOTP(@Body() verifyOtpDto: VerifyOtpDto) {
    return this.authService.verifyMobileOTP(verifyOtpDto);
  }
}
