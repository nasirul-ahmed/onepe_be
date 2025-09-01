import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JWTConfigModule } from 'src/configuration/jwt';
import { JWTConfigService } from 'src/configuration/jwt/configuration.service';
import { SecurityConfigModule } from 'src/configuration/security';
import { JWTModule } from '../jwt/jwt.module';
import { JWTService } from '../jwt/jwt.service';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { OTP } from './entities/otp.entity';
import { OTP_Providers } from './repositories/otp.repository';
import { OTPService } from './services/otp.service';

@Module({
  imports: [UsersModule, JWTModule, JWTConfigModule, SecurityConfigModule, TypeOrmModule.forFeature([OTP])],
  providers: [AuthService, JWTService, OTPService, JWTConfigService, ...OTP_Providers],
  controllers: [AuthController],
  exports: [AuthService, JWTService, OTPService],
})
export class AuthModule {}
