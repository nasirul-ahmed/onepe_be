import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthMethod, UserStatus } from '@shared/enums/user-enums';
import { JWTService } from '../jwt/jwt.service';
import { UsersService } from '../users/users.service';
import { RequestOtpDto, VerifyOtpDto } from './dtos/login.dto';
import { IToken } from './interfaces/token.interface';
import { OTPService } from './services/otp.service';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JWTService,
    private readonly otpService: OTPService,
  ) {}

  async requestMobileOTP(requestOtpDto: RequestOtpDto) {
    const { phone } = requestOtpDto;

    let user = await this.usersService.findByPhone(phone);

    if (!user) {
      user = await this.usersService.createWithPhone(phone);
    }

    await this.otpService.createOTP(phone, 'login');

    return { message: 'OTP sent successfully' };
  }

  async verifyMobileOTP(verifyOtpDto: VerifyOtpDto) {
    const { phone, otp } = verifyOtpDto;

    const isValid = await this.otpService.verifyOTP(phone, otp, 'login');

    if (!isValid) {
      throw new UnauthorizedException('Invalid OTP');
    }

    const user = await this.usersService.findByPhone(phone);

    if (!user) {
      throw new BadRequestException('User not found');
    }

    if (!user.phoneVerified) {
      await this.usersService.updatePhoneVerification(user.id, true);
    }

    if (user.status === 'pending_verification') {
      await this.usersService.updateStatus(user.id, UserStatus.ACTIVE);
    }

    await this.usersService.updateLastActivity(user.id);

    const payload: IToken = {
      id: user.id,
      phone: user.phone,
      role: user.role,
      authMethod: AuthMethod.MOBILE,
    };

    const accessToken = this.jwtService.generateToken(payload);

    return {
      access_token: accessToken,
      user: {
        id: user.id,
        email: user.email,
        phone: user.phone,
        firstName: user.firstName,
        lastName: user.lastName,
        role: user.role,
      },
    };
  }
}
