import { AuthService } from '@modules/auth';
import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import { ErrorCodes } from '@shared/constants';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { OtpType } from '@shared/enums/otp-type.enum';
import { AuthGuard } from '@shared/guards/auth.guard';
import { Request, Response } from 'express';
import { RequestOtpDto } from '../dtos/auth.dto';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('request-otp')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Request OTP for login' })
  @ApiResponse({ status: 200, description: 'OTP sent successfully' })
  @ApiResponse({ status: 400, description: 'Invalid request' })
  requestOTP(@Body() body: RequestOtpDto) {
    return this.authService.requestOTP(body);
  }

  @Post('verify-mobile-otp')
  @HttpCode(HttpStatus.OK)
  async verifyMobileOTP(
    @Res({ passthrough: true }) response: Response,
    @Body() data: { phone: string; otp: string; type: OtpType },
  ) {
    const result = await this.authService.verifyMobileOTP({
      phone: data.phone,
      otp: data.otp,
      type: data.type,
    });

    response.cookie('refreshToken', result.refresh_token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: '/',
      domain: process.env.COOKIE_DOMAIN || undefined,
    });

    return { accessToken: result.access_token, user: result.user };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refreshTokens(
    @Req() req: Request,
    @Res({ passthrough: true }) response: Response,
    @Body() body?: { userId: string; refreshToken?: string },
  ) {
    const sessionId = req.cookies?.refreshToken || body?.refreshToken;
    const userId = body?.userId;

    if (!sessionId || !userId) {
      throw new UnauthorizedException({
        message: 'Invalid refresh request: missing credentials',
        code: ErrorCodes.REFRESH_TOKEN_NOT_FOUND,
      });
    }
    const newTokens = await this.authService.refreshToken(sessionId, userId);

    response.cookie('refreshToken', newTokens.refresh_token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 7 * 24 * 60 * 60 * 1000,
      path: '/',
      domain: process.env.COOKIE_DOMAIN || undefined,
    });

    return {
      access_token: newTokens.access_token,
    };
  }

  @UseGuards(AuthGuard)
  @IsAuthenticated(true)
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request, @Res({ passthrough: true }) response: Response) {
    const sessionId = req.cookies?.refreshToken;
    const user = req.user;

    if (sessionId && user?.id) {
      await this.authService.logout(sessionId, user.id);
    }
    response.clearCookie('refreshToken', {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      path: '/',
      // domain: process.env.COOKIE_DOMAIN || undefined,
    });

    return {
      success: true,
      message: 'Logged out successfully',
    };
  }
}
