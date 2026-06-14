import { JWTConfigService } from '@configuration/jwt';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthUser } from '@shared/interfaces/AuthUser';
import { sign, TokenExpiredError, verify } from 'jsonwebtoken';

@Injectable()
export class JWTService {
  constructor(private readonly jwtConfigService: JWTConfigService) {}

  public generateToken(data: any, expiresIn: any = this.jwtConfigService.validity): string {
    return sign(data, this.jwtConfigService.secret, { expiresIn });
  }

  public generateRefreshToken(data: AuthUser, expiresIn: any = this.jwtConfigService.validity): string {
    return sign(data, this.jwtConfigService.refreshSecret, { expiresIn });
  }

  public async verifyJwt(token: string, secret?: string): Promise<AuthUser> {
    return new Promise<any>((resolve, reject) => {
      verify(token, secret ?? this.jwtConfigService.secret, async (err, decoded) => {
        if (err) {
          if (err instanceof TokenExpiredError) {
            reject(new UnauthorizedException('Token expired'));
          } else {
            reject(new UnauthorizedException('Invalid token'));
          }
        }

        resolve(decoded as AuthUser);
      });
    });
  }

  public async verifyRefreshToken(token: string): Promise<AuthUser> {
    return this.verifyJwt(token, this.jwtConfigService.refreshSecret);
  }
}
