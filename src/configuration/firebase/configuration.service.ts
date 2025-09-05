import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FirebaseConfigurationInterface } from '@shared/interfaces/IFirebaseConfigOptions';
import * as admin from 'firebase-admin';

@Injectable()
export class FirebaseConfigService {
  constructor(private readonly configService: ConfigService) {}

  get config(): FirebaseConfigurationInterface {
    return this.configService.get<FirebaseConfigurationInterface>('firebase');
  }

  get enabled(): boolean {
    return this.config.enabled;
  }

  /**
   * Get Firebase service account from JSON string
   */
  getServiceAccount(): admin.ServiceAccount | null {
    if (!this.config.serviceAccount) {
      return null;
    }

    try {
      return JSON.parse(this.config.serviceAccount) as admin.ServiceAccount;
    } catch (error) {
      console.error('Failed to parse Firebase service account JSON:', error);
      return null;
    }
  }

  /**
   * Get Firebase app initialization options
   */
  getAppOptions(): admin.AppOptions | null {
    const serviceAccount = this.getServiceAccount();
    if (!serviceAccount) {
      return null;
    }

    return {
      credential: admin.credential.cert(serviceAccount),
    };
  }

  /**
   * Validate Firebase configuration
   */
  validateConfiguration(): { isValid: boolean; errors: string[] } {
    const errors: string[] = [];

    if (!this.enabled) {
      return { isValid: true, errors: [] }; // Valid to have Firebase disabled
    }

    if (!this.config.serviceAccount) {
      errors.push('FIREBASE_SERVICE_ACCOUNT is required when Firebase is enabled');
    } else {
      const serviceAccount = this.getServiceAccount();
      if (!serviceAccount) {
        errors.push('Invalid FIREBASE_SERVICE_ACCOUNT JSON format');
      } else if (!serviceAccount.projectId) {
        errors.push('Service account must include projectId');
      }
    }

    return {
      isValid: errors.length === 0,
      errors,
    };
  }
}
