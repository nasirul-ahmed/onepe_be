import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JWTConfigModule } from 'src/configuration/jwt';
import { JWTConfigService } from 'src/configuration/jwt/configuration.service';
import { JWTModule } from '../jwt/jwt.module';
import { JWTService } from '../jwt/jwt.service';
import { UsersModule } from '../users/users.module';
import { AuthService } from './auth.service';
import { OTP } from '../database/entities/otp.entity';
import { OTP_Providers } from './repositories/otp.repository';
import { OTPService } from './services/otp.service';
import { CMSUser } from '../database/entities/cms-user.entity';

@Module({
  imports: [UsersModule, JWTModule, JWTConfigModule, TypeOrmModule.forFeature([OTP, CMSUser])],
  providers: [AuthService, JWTService, OTPService, JWTConfigService, ...OTP_Providers],
  controllers: [],
  exports: [AuthService, JWTService, OTPService],
})
export class AuthModule {}
