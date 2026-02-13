import { Body, Controller, Post } from '@nestjs/common';
import { AuthService } from '@onepe/modules/auth/auth.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('cms-login')
  login(@Body() payload: any) {
    return this.authService.cmsLogin(payload.email, payload.password);
  }

  @Post('cms-create-user')
  createAdminUser(@Body() payload: any) {
    return this.authService.createAdmin(payload);
  }

  @Post('cms-create-user')
  createAdminUser(@Body() payload: any) {
    return this.authService.createAdmin(payload);
  }
}
