import type { CookieSerializeOptions } from '@fastify/cookie';
import { CmsActor } from '@modules/cms/cms-audit.service';
import { CmsAuthGuard } from '@modules/cms/cms-auth.guard';
import { CmsAuthService } from '@modules/cms/cms-auth.service';
import { clientIp, CmsRequest, userAgent } from '@modules/cms/cms-request';
import { CMS_SESSION_IDLE_HOURS } from '@modules/cms/cms-session.service';
import { toCmsUserView } from '@modules/cms/cms-users.service';
import { CurrentCmsActor } from '@modules/cms/cms.decorators';
import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { RateLimit, RateLimitGuard } from '@shared/guards/rate-limit.guard';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { CmsChallengeDto, CmsLoginDto, CmsVerifyCodeDto } from '../../dtos/cms/cms-auth.dto';

export const CMS_REFRESH_COOKIE = 'cmsRefreshToken';
const WINDOW = 15 * 60;

/**
 * Its own name and path, so it never collides with the customer `refreshToken` cookie and is only sent to the CMS
 * auth routes. SameSite=Strict: the admin app is served from the same site as the API.
 */
function cmsCookieOptions(maxAge?: number): CookieSerializeOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    path: '/cms/auth',
    domain: process.env.COOKIE_DOMAIN || undefined,
    ...(maxAge !== undefined ? { maxAge } : {}),
  };
}

const ctxOf = (req: FastifyRequest) => ({ ip: clientIp(req), userAgent: userAgent(req) });

@ApiTags('cms')
@Controller('cms/auth')
@UseGuards(RateLimitGuard)
export class CmsAuthController {
  constructor(private readonly auth: CmsAuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  // Per account and per address. The account also locks after 5 wrong passwords or codes (CmsAuthService).
  @RateLimit(
    { ttl: WINDOW, limit: 10, bodyKey: 'email', message: 'Too many sign-in attempts' },
    { ttl: WINDOW, limit: 30, byIp: true, message: 'Too many sign-in attempts' },
  )
  @ApiOperation({ summary: 'Step 1: email + password. Returns a 5-minute challenge for the TOTP step.' })
  login(@Body() body: CmsLoginDto, @Req() req: FastifyRequest) {
    return this.auth.login(body.email, body.password, ctxOf(req));
  }

  @Post('totp/enrol')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ ttl: WINDOW, limit: 20, byIp: true })
  @ApiOperation({ summary: 'First sign-in only: returns the TOTP secret and otpauth URI for the QR code' })
  enrol(@Body() body: CmsChallengeDto) {
    return this.auth.startEnrolment(body.challengeToken);
  }

  @Post('totp/verify')
  @HttpCode(HttpStatus.OK)
  @RateLimit({ ttl: WINDOW, limit: 30, byIp: true, message: 'Too many verification attempts' })
  @ApiOperation({ summary: 'Step 2: the 6-digit code. Starts the session (refresh cookie + access token).' })
  async verify(
    @Body() body: CmsVerifyCodeDto,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    const result = await this.auth.verifyCode(body.challengeToken, body.code, ctxOf(req));
    res.setCookie(CMS_REFRESH_COOKIE, result.refreshToken, cmsCookieOptions(CMS_SESSION_IDLE_HOURS * 3600));
    return { accessToken: result.accessToken, user: result.user };
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  // Generous: every page load refreshes, and several admins can share one office IP. Guessing a 256-bit token is not
  // the threat; this only caps load.
  @RateLimit({ ttl: 5 * 60, limit: 300, byIp: true })
  @ApiOperation({ summary: 'Rotates the refresh cookie and returns a new access token' })
  async refresh(@Req() req: FastifyRequest, @Res({ passthrough: true }) res: FastifyReply) {
    try {
      const result = await this.auth.refresh(req.cookies?.[CMS_REFRESH_COOKIE]);
      res.setCookie(CMS_REFRESH_COOKIE, result.refreshToken, cmsCookieOptions(CMS_SESSION_IDLE_HOURS * 3600));
      return { accessToken: result.accessToken };
    } catch (error) {
      res.clearCookie(CMS_REFRESH_COOKIE, cmsCookieOptions());
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CmsAuthGuard)
  async logout(
    @Req() req: CmsRequest,
    @CurrentCmsActor() actor: CmsActor,
    @Res({ passthrough: true }) res: FastifyReply,
  ) {
    await this.auth.logout(req.cmsSessionId, actor);
    res.clearCookie(CMS_REFRESH_COOKIE, cmsCookieOptions());
    return { success: true };
  }

  @Get('me')
  @UseGuards(CmsAuthGuard)
  me(@Req() req: CmsRequest) {
    return toCmsUserView(req.cmsUser);
  }
}
