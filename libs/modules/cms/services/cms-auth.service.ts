import { Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { NotFoundClientError } from '@shared/errors/client/not-found.error';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import * as bcrypt from 'bcrypt';
import { JWTService } from '../../jwt/jwt.service';
import { CMSUsersService } from './cms-users.service';

export interface CMSLoginDto {
  email: string;
  password: string;
}

export interface CMSToken {
  id: string;
  email: string;
  role: string;
  authMethod: string;
  iat?: number;
  exp?: number;
}

export interface CMSLoginResponse {
  access_token: string;
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    role: string;
  };
}

@Injectable()
export class CMSAuthService {
  constructor(
    private readonly cmsUsersService: CMSUsersService,
    private readonly jwtService: JWTService,
  ) {}

  async login(loginDto: CMSLoginDto): Promise<CMSLoginResponse> {
    const { email, password } = loginDto;

    // Find CMS user by email
    const cmsUser = await this.cmsUsersService.findByEmail(email);

    if (!cmsUser) {
      throw new NotFoundClientError({
        message: 'Invalid credentials',
        code: ErrorCodes.UNAUTHORIZED,
        context: {},
      });
    }

    // Check if user is active
    if (cmsUser.status !== 'active') {
      throw new NotValidClientError({
        message: 'CMS account is not active',
        code: ErrorCodes.UNAUTHORIZED,
        context: 'login',
      });
    }

    // Verify password
    const isPasswordValid = await bcrypt.compare(password, cmsUser.password);
    if (!isPasswordValid) {
      throw new NotValidClientError({
        message: 'Invalid credentials',
        code: ErrorCodes.UNAUTHORIZED,
        context: {},
      });
    }

    // Update last login
    await this.cmsUsersService.updateLastLogin(cmsUser.id);

    // Generate CMS token (using admin token method)
    const payload = {
      id: cmsUser.id,
      email: cmsUser.email,
      role: cmsUser.role,
      authMethod: 'email',
    };

    const accessToken = this.jwtService.generateAdminToken(payload as any);

    return {
      access_token: accessToken,
      user: {
        id: cmsUser.id,
        email: cmsUser.email,
        firstName: cmsUser.firstName,
        lastName: cmsUser.lastName,
        role: cmsUser.role,
      },
    };
  }

  async validateCMSToken(token: string): Promise<CMSToken> {
    try {
      console.log('CMSAuthService - Validating token:', token.substring(0, 20) + '...');
      const decoded = await this.jwtService.verifyAdminToken(token);
      console.log('CMSAuthService - Token decoded:', decoded);

      // Additional validation: ensure CMS user still exists and is active
      const cmsUser = await this.cmsUsersService.findById(decoded.id);
      console.log('CMSAuthService - CMS user found:', cmsUser ? 'yes' : 'no');

      if (!cmsUser || cmsUser.status !== 'active') {
        throw new NotValidClientError({
          message: 'Invalid CMS token',
          code: ErrorCodes.UNAUTHORIZED,
          context: {},
        });
      }

      return {
        id: decoded.id,
        email: decoded.email || cmsUser.email,
        role: decoded.role,
        authMethod: decoded.authMethod || 'email',
        iat: decoded.iat,
        exp: decoded.exp,
      };
    } catch (error) {
      console.log('CMSAuthService - Token validation error:', error.message);
      throw new NotValidClientError({
        message: 'Invalid CMS token',
        code: ErrorCodes.UNAUTHORIZED,
        context: {},
      });
    }
  }
}
