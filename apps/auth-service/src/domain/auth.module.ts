import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JWTConfigModule } from 'src/configuration/jwt';
import { JWTConfigService } from 'src/configuration/jwt/configuration.service';
import { AuthService } from './auth.service';
import { OTP } from './entities/otp.entity';
import { OTP_Providers } from './repositories/otp.repository';
import { OTPService } from './services/otp.service';
import { JWTModule } from '@onepe/modules/jwt/jwt.module';
import { JWTService } from '@onepe/modules/jwt/jwt.service';

@Module({
  imports: [JWTModule, JWTConfigModule, TypeOrmModule.forFeature([OTP])],
  providers: [AuthService, JWTService, OTPService, JWTConfigService, ...OTP_Providers],
  controllers: [],
  exports: [AuthService, JWTService, OTPService],
})
export class AuthModule {}
