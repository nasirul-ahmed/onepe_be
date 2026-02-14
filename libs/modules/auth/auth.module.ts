import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
// import { JWTModule } from '../jwt/jwt.module';
import { JWTConfigModule } from '@configuration/jwt';
import { JwtModule } from '@nestjs/jwt';
import { CMSUser } from '../database/entities/cms-user.entity';
import { OTP } from '../database/entities/otp.entity';
import { UsersModule } from '../users/users.module';
import { AuthService } from './auth.service';
import { OTP_Providers } from './repositories/otp.repository';
import { OTPService } from './services/otp.service';

@Module({
  imports: [UsersModule, JwtModule.register({}), JWTConfigModule, TypeOrmModule.forFeature([OTP, CMSUser])],
  providers: [AuthService, OTPService, ...OTP_Providers],
  exports: [AuthService],
})
export class AuthModule {}
