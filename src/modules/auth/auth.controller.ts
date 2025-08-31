import { Body, Controller, Post } from '@nestjs/common';
import { Public } from '@shared/decorators/public.decorator';
import { AuthService } from './auth.service';
import { RequestOtpDto, VerifyOtpDto } from './dtos/login.dto';

@Controller('auth')
export class AuthController {
  constructor(private authService: AuthService) {}

  @Public()
  @Post('mobile/request-otp')
  async requestOTP(@Body() requestOtpDto: RequestOtpDto) {
    return this.authService.requestMobileOTP(requestOtpDto);
  }

  @Public()
  @Post('mobile/verify-otp')
  async verifyOTP(@Body() verifyOtpDto: VerifyOtpDto) {
    return this.authService.verifyMobileOTP(verifyOtpDto);
  }
}
