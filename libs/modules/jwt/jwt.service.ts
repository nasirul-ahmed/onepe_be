import { Injectable, UnauthorizedException } from '@nestjs/common';
import { sign, TokenExpiredError, verify } from 'jsonwebtoken';
import { JWTConfigService } from 'src/configuration/jwt';
import { IToken } from '../auth/interfaces/token.interface';

@Injectable()
export class JWTService {
  constructor(private readonly jwtConfigService: JWTConfigService) {}

  public generateToken(data: any, expiresIn: any = this.jwtConfigService.validity): string {
    return sign(data, this.jwtConfigService.secret, { expiresIn });
  }

  public generateRefreshToken(data: IToken, expiresIn: any = this.jwtConfigService.validity): string {
    return sign(data, this.jwtConfigService.secret, { expiresIn });
  }

  public generateAdminToken(data: IToken, expiresIn: any = this.jwtConfigService.validity): string {
    return sign(data, this.jwtConfigService.adminSecret, { expiresIn });
  }

  public async verifyJwt(token: string, secret?: string): Promise<any> {
    return new Promise<any>((resolve, reject) => {
      verify(token, secret ?? this.jwtConfigService.secret, async (err, decoded) => {
        if (err) {
          if (err instanceof TokenExpiredError) {
            reject(new UnauthorizedException('Token expired'));
          } else {
            reject(new UnauthorizedException('Invalid token'));
          }
        }

        resolve(decoded as any);
      });
    });
  }

  public async verifyRefreshToken(token: string): Promise<IToken> {
    return this.verifyJwt(token, this.jwtConfigService.secret);
  }

  public async verifyAdminToken(token: string): Promise<IToken> {
    return this.verifyJwt(token, this.jwtConfigService.adminSecret);
  }
}
