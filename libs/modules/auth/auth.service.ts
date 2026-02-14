import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ErrorCodes } from '@shared/constants/error-codes';
import { CreateAdminDto, RequestOtpDto, VerifyOtpDto } from '@shared/dtos/auth.dto';
import { AuthMethod, UserStatus } from '@shared/enums/user-enums';
import { NotFoundClientError } from '@shared/errors/client/not-found.error';
import { NotValidClientError } from '@shared/errors/client/not-valid.error';
import { IToken } from '@shared/interfaces/IToken';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { CMSUser } from '../database/entities/cms-user.entity';
import { UsersService } from '../users/users.service';
import { OTPService } from './services/otp.service';
import { InjectRepository } from '@nestjs/typeorm';

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly otpService: OTPService,
    @InjectRepository(CMSUser) private userRepository: Repository<CMSUser>,
  ) {}

  async generateTokens(user: Record<string, string>) {
    const payload = {
      sub: user.id,
      role: user.role,
    };

    const accessToken = this.jwtService.sign(payload, {
      secret: process.env.JWT_SECRET,
      expiresIn: '30m',
    });

    const refreshToken = this.jwtService.sign(payload, {
      secret: process.env.JWT_REFRESH_SECRET,
      expiresIn: '7d',
    });

    return { accessToken, refreshToken };
  }

  // User login with mobile number and OTP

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
      throw new NotValidClientError({
        message: 'Invalid OTP',
        code: ErrorCodes.INVALID_CREDENTIALS,
        context: {},
      });
    }

    const user = await this.usersService.findByPhone(phone);

    if (!user) {
      throw new NotFoundClientError({
        message: 'User not found',
        code: ErrorCodes.UNAUTHORIZED,
        context: {},
      });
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

    const accessToken = this.jwtService.sign(payload);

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

  // Admin login with email and password
  async cmsLogin(email: string, password: string) {
    const user = await this.usersService.findByEmail(email);

    if (!user) throw new UnauthorizedException();

    const isValid = await bcrypt.compare(password, user.password);

    if (!isValid) throw new UnauthorizedException();

    const payload: IToken = {
      id: user.id,
      email: user.email,
      role: user.role,
      authMethod: AuthMethod.EMAIL,
    };

    return {
      access_token: this.jwtService.sign(payload),
    };
  }

  async createAdmin(createAdminDto: CreateAdminDto) {
    const { email, password } = createAdminDto;

    const existing = await this.usersService.findByEmail(email);
    if (existing) {
      throw new Error('User already exists, Please login');
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const user = this.userRepository.create({
      password: hashedPassword,
      ...createAdminDto,
    });
    return this.userRepository.save(user);
  }
}
