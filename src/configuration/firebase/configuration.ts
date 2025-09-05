import { registerAs } from '@nestjs/config';
import { FirebaseConfigurationInterface } from '@shared/interfaces/IFirebaseConfigOptions';

export default registerAs(
  'firebase',
  (): FirebaseConfigurationInterface => ({
    serviceAccount: process.env.FIREBASE_SERVICE_ACCOUNT,
    enabled: process.env.FIREBASE_ENABLED === 'true',
  }),
);
