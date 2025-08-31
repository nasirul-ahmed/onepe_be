import { Injectable, UnauthorizedException } from '@nestjs/common';
import { sign, TokenExpiredError, verify } from 'jsonwebtoken';
import { JWTConfigService } from 'src/configuration/jwt';

@Injectable()
export class JWTService {
  constructor(private readonly jwtConfigService: JWTConfigService) {}

  public generateToken(data: any, expiresIn: string | number = this.jwtConfigService.validity): string {
    return sign(data, this.jwtConfigService.secret, { expiresIn });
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
}
