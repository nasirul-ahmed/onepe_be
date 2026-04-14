import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WalletModule } from '../wallet/wallet.module';
import { UsersService } from './users.service';
import { User } from '@modules/database/entities/user.entity';

@Module({
  imports: [TypeOrmModule.forFeature([User]), WalletModule],
  providers: [UsersService],
  exports: [UsersService],
  controllers: [],
})
export class UsersModule {}
