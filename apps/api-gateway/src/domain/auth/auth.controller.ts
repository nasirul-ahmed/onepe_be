import { Body, Controller, Post } from '@nestjs/common';
import { AuthProxy } from './auth.proxy';

@Controller('auth')
export class AuthController {
  constructor(private readonly authProxy: AuthProxy) {}

  @Post('login')
  login(@Body() payload: any) {
    return this.authProxy.login(payload);
  }

  @Post('refresh')
  refresh(@Body() payload: any) {
    return this.authProxy.refresh(payload);
  }

  @Post('logout')
  logout(@Body() payload: any) {
    return this.authProxy.logout(payload);
  }
}
