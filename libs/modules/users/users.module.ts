import { UserPreference } from '@modules/database/entities/user-preferences.entity';
import { User } from '@modules/database/entities/user.entity';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WalletModule } from '../wallet/wallet.module';
import { UserPreferenceService } from './user-preference.service';
import { UsersService } from './users.service';

@Module({
  imports: [TypeOrmModule.forFeature([User, UserPreference]), WalletModule],
  providers: [UsersService, UserPreferenceService],
  exports: [UsersService, UserPreferenceService],
})
export class UsersModule {}
