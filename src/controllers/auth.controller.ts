import {
  AuthService,
  REFRESH_TOKEN_COOKIE,
  refreshTokenCookieBaseOptions,
  refreshTokenCookieOptions,
} from '@modules/auth';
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
import { AuthGuard } from '@shared/guards/auth.guard';
import { RateLimit, RateLimitGuard } from '@shared/guards/rate-limit.guard';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { RefreshTokenDto, RequestOtpDto, VerifyOtpDto } from '../dtos/auth.dto';

const RATE_LIMIT_WINDOW_SECONDS = 300;

@Controller('auth')
@UseGuards(RateLimitGuard)
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('request-otp')
  @HttpCode(HttpStatus.OK)
  // Per phone number, not per IP: this creates users and (once SMS is wired up) costs money per call.
  @RateLimit({ ttl: RATE_LIMIT_WINDOW_SECONDS, limit: 5, bodyKey: 'phone', message: 'Too many OTP requests' })
  @ApiOperation({ summary: 'Request OTP for login' })
  @ApiResponse({ status: 200, description: 'OTP sent successfully' })
  @ApiResponse({ status: 400, description: 'Invalid request' })
  requestOTP(@Body() body: RequestOtpDto) {
    return this.authService.requestOTP(body);
  }

  @Post('verify-mobile-otp')
  @HttpCode(HttpStatus.OK)
  // Caps brute force across source addresses; OTPService also burns the code after 5 attempts.
  @RateLimit({ ttl: RATE_LIMIT_WINDOW_SECONDS, limit: 10, bodyKey: 'phone', message: 'Too many verification attempts' })
  async verifyMobileOTP(@Res({ passthrough: true }) response: FastifyReply, @Body() data: VerifyOtpDto) {
    const result = await this.authService.verifyMobileOTP({
      phone: data.phone,
      otp: data.otp,
      type: data.type,
    });

    response.setCookie(REFRESH_TOKEN_COOKIE, result.refresh_token, refreshTokenCookieOptions());

    return { accessToken: result.access_token, user: result.user };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ ttl: RATE_LIMIT_WINDOW_SECONDS, limit: 30, bodyKey: 'userId' })
  async refreshTokens(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) response: FastifyReply,
    @Body() body?: RefreshTokenDto,
  ) {
    const sessionId = req.cookies?.[REFRESH_TOKEN_COOKIE] || body?.refreshToken;
    const userId = body?.userId;

    if (!sessionId || !userId) {
      throw new UnauthorizedException({
        message: 'Invalid refresh request: missing credentials',
        code: ErrorCodes.REFRESH_TOKEN_NOT_FOUND,
      });
    }
    const newTokens = await this.authService.refreshToken(userId, sessionId);

    response.setCookie(REFRESH_TOKEN_COOKIE, newTokens.refresh_token, refreshTokenCookieOptions());

    return {
      access_token: newTokens.access_token,
    };
  }

  @UseGuards(AuthGuard)
  @IsAuthenticated(true)
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: FastifyRequest, @Res({ passthrough: true }) response: FastifyReply) {
    const sessionId = req.cookies?.[REFRESH_TOKEN_COOKIE];
    const user = req.user;

    if (sessionId && user?.id) {
      await this.authService.logout(user.id, sessionId);
    }
    response.clearCookie(REFRESH_TOKEN_COOKIE, refreshTokenCookieBaseOptions());

    return {
      success: true,
      message: 'Logged out successfully',
    };
  }
}
