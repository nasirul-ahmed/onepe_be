import {
  AuthService,
  readClientInfo,
  REFRESH_TOKEN_COOKIE,
  refreshTokenCookieBaseOptions,
  refreshTokenCookieOptions,
} from '@modules/auth';
import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import { ErrorCodes } from '@shared/constants';
import { IsAuthenticated } from '@shared/decorators/is-authenticated.decorator';
import { NotAuthenticatedClientError } from '@shared/errors/client/not-authenticated.error';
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
  async verifyMobileOTP(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) response: FastifyReply,
    @Body() data: VerifyOtpDto,
  ) {
    const client = readClientInfo(req.headers);
    const result = await this.authService.verifyMobileOTP(
      { phone: data.phone, otp: data.otp, type: data.type },
      client,
    );

    // Native apps keep the refresh token in Keychain/Keystore; the web keeps it in the httpOnly cookie, never in JS.
    if (client.native)
      return { accessToken: result.access_token, refreshToken: result.refresh_token, user: result.user };

    response.setCookie(REFRESH_TOKEN_COOKIE, result.refresh_token, refreshTokenCookieOptions());
    return { accessToken: result.access_token, user: result.user };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  // Keyed by IP: the request carries no trustworthy identity until the token is checked.
  @RateLimit({ ttl: RATE_LIMIT_WINDOW_SECONDS, limit: 30 })
  async refreshTokens(
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) response: FastifyReply,
    @Body() body?: RefreshTokenDto,
  ) {
    const client = readClientInfo(req.headers);
    // Native: the body only. Never the cookie: a native response carries the new refresh token in JSON, so accepting
    // the cookie would let any page that can send it read a fresh refresh token. Web: the cookie (or a body token).
    const refreshToken = client.native ? body?.refreshToken : req.cookies?.[REFRESH_TOKEN_COOKIE] || body?.refreshToken;

    if (!refreshToken) {
      throw new NotAuthenticatedClientError({
        context: 'AuthController.refreshTokens',
        message: 'Invalid refresh request: missing credentials',
        code: ErrorCodes.REFRESH_TOKEN_NOT_FOUND,
      });
    }
    const newTokens = await this.authService.refreshToken(refreshToken, client);

    // The token rotates on every refresh: the client must store the new one; the old one stops working.
    if (client.native) return { access_token: newTokens.access_token, refresh_token: newTokens.refresh_token };

    response.setCookie(REFRESH_TOKEN_COOKIE, newTokens.refresh_token, refreshTokenCookieOptions());
    return { access_token: newTokens.access_token };
  }

  @UseGuards(AuthGuard)
  @IsAuthenticated(true)
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: FastifyRequest, @Res({ passthrough: true }) response: FastifyReply) {
    // The session named by the caller's own access token: works for the cookie (web) and the body token (native).
    await this.authService.logout(req.user!.id, req.user!.sessionId);
    response.clearCookie(REFRESH_TOKEN_COOKIE, refreshTokenCookieBaseOptions());

    return { success: true, message: 'Logged out successfully' };
  }

  @UseGuards(AuthGuard)
  @IsAuthenticated(true)
  @Post('logout-all')
  @HttpCode(HttpStatus.OK)
  async logoutAll(@Req() req: FastifyRequest, @Res({ passthrough: true }) response: FastifyReply) {
    await this.authService.logoutAllDevices(req.user!.id);
    response.clearCookie(REFRESH_TOKEN_COOKIE, refreshTokenCookieBaseOptions());

    return { success: true, message: 'Logged out of all devices' };
  }

  /** The caller's signed-in devices, for "Manage devices". */
  @UseGuards(AuthGuard)
  @IsAuthenticated(true)
  @Get('sessions')
  listSessions(@Req() req: FastifyRequest) {
    return this.authService.listSessions(req.user!.id, req.user!.sessionId);
  }

  /** Signs out one of the caller's own devices. 404 for a session that is not theirs or already ended. */
  @UseGuards(AuthGuard)
  @IsAuthenticated(true)
  @Delete('sessions/:id')
  @HttpCode(HttpStatus.OK)
  async revokeSession(@Req() req: FastifyRequest, @Param('id') id: string) {
    await this.authService.revokeSession(req.user!.id, id);
    return { success: true };
  }
}
