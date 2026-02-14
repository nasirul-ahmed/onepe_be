import { Body, Controller, Post } from '@nestjs/common';
import { AuthService } from '@onepe/modules/auth/auth.service';
import { RequestOtpDto, VerifyOtpDto } from '@onepe/shared/dtos/auth.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('cms/login')
  login(@Body() payload: any) {
    return this.authService.cmsLogin(payload.email, payload.password);
  }

  @Post('cms/create-user')
  createAdminUser(@Body() payload: any) {
    return this.authService.createAdmin(payload);
  }

  @Post('mobile/request-otp')
  async requestOTP(@Body() requestOtpDto: RequestOtpDto) {
    return this.authService.requestMobileOTP(requestOtpDto);
  }

  @Post('mobile/verify-otp')
  async verifyOTP(@Body() verifyOtpDto: VerifyOtpDto) {
    return this.authService.verifyMobileOTP(verifyOtpDto);
  }
}
