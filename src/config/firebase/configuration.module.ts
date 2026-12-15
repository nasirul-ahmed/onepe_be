import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import firebaseConfiguration from './configuration';
import { FirebaseConfigService } from './configuration.service';

@Module({
  imports: [ConfigModule.forFeature(firebaseConfiguration)],
  providers: [FirebaseConfigService],
  exports: [FirebaseConfigService],
})
export class FirebaseConfigModule {}
