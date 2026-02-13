import { Injectable } from '@nestjs/common';
import { ErrorCodes } from '@shared/constants/error-codes';
import { AuthMethod, UserStatus } from '@shared/enums/user-enums';
import { NotFoundClientError } from '@shared/errors/client/not-found.error';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
// import { UsersService } from '../users/users.service';
import { RequestOtpDto, VerifyOtpDto } from './dtos/login.dto';
import { IToken } from './interfaces/token.interface';
import { OTPService } from './services/otp.service';
import { JWTService } from '@onepe/modules/jwt/jwt.service';

@Injectable()
export class AuthService {
  constructor(
    // private readonly usersService: UsersService,
    private readonly jwtService: JWTService,
    private readonly otpService: OTPService,
  ) {}

  async requestMobileOTP(requestOtpDto: RequestOtpDto) {
    const { phone } = requestOtpDto;

    let user = null; // await this.usersService.findByPhone(phone);

    if (!user) {
      user = null; // await this.usersService.createWithPhone(phone);
    }

    await this.otpService.createOTP(phone, 'login');

    return { message: 'OTP sent successfully' };
  }

  async verifyMobileOTP(verifyOtpDto: VerifyOtpDto) {
    const { phone, otp } = verifyOtpDto;

    const isValid = await this.otpService.verifyOTP(phone, otp, 'login');

    if (!isValid) {
      throw new NotValidClientError({
        message: 'Invalid OTP',
        code: ErrorCodes.INVALID_CREDENTIALS,
        context: {},
      });
    }

    const user = null; // await this.usersService.findByPhone(phone);

    if (!user) {
      throw new NotFoundClientError({
        message: 'User not found',
        code: ErrorCodes.UNAUTHORIZED,
        context: {},
      });
    }

    if (!user.phoneVerified) {
      null; // await this.usersService.updatePhoneVerification(user.id, true);
    }

    if (user.status === 'pending_verification') {
      null; // await this.usersService.updateStatus(user.id, UserStatus.ACTIVE);
    }

    null; // await this.usersService.updateLastActivity(user.id);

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
