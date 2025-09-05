# Firebase Configuration

The Firebase configuration module provides a simple setup for Firebase Admin SDK integration for push notifications.

## Features

- **Service Account JSON String**: Simple configuration using JSON string
- **Validation**: Built-in configuration validation  
- **Push Notifications**: Focused on push notification functionality
- **Development Mode**: Graceful fallback when Firebase is not configured
- **Type Safety**: Full TypeScript support with interfaces

## Configuration

Set the Firebase service account JSON as an environment variable:

```bash
FIREBASE_SERVICE_ACCOUNT='{"type":"service_account","project_id":"your-project",...}'
FIREBASE_ENABLED=true
```

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `FIREBASE_ENABLED` | Yes | Enable/disable Firebase functionality |
| `FIREBASE_SERVICE_ACCOUNT` | Yes | Complete service account JSON as string |

## Firebase Service Account Setup

1. **Go to Firebase Console**: Visit [Firebase Console](https://console.firebase.google.com/)
2. **Select Project**: Choose your Firebase project
3. **Navigate to Settings**: Click on gear icon → Project Settings
4. **Service Accounts Tab**: Go to "Service accounts" tab
5. **Generate Key**: Click "Generate new private key"
6. **Download JSON**: Save the JSON file securely
7. **Set Environment Variable**: Copy the entire JSON content to `FIREBASE_SERVICE_ACCOUNT`

## Configuration Service Usage

```typescript
import { FirebaseConfigService } from 'src/configuration/firebase';

@Injectable()
export class SomeService {
  constructor(private firebaseConfig: FirebaseConfigService) {}

  initializeFirebase() {
    if (!this.firebaseConfig.enabled) {
      console.log('Firebase is disabled');
      return;
    }

    const validation = this.firebaseConfig.validateConfiguration();
    if (!validation.isValid) {
      console.error('Firebase config invalid:', validation.errors);
      return;
    }

    const appOptions = this.firebaseConfig.getAppOptions();
    const app = admin.initializeApp(appOptions);
  }
}
```

## Configuration Interface

```typescript
interface FirebaseConfigurationInterface {
  serviceAccount?: string;
  enabled: boolean;
}
```

## Available Methods

### `getServiceAccount(): admin.ServiceAccount | null`
Returns the parsed service account object from the JSON string.

### `getAppOptions(): admin.AppOptions | null`
Returns Firebase app initialization options with credentials.

### `validateConfiguration(): { isValid: boolean; errors: string[] }`
Validates the current configuration and returns validation results.

### Configuration Properties
- `enabled: boolean` - Whether Firebase is enabled

## Integration with Push Service

The push service automatically uses the Firebase configuration:

```typescript
@Injectable()
export class PushService {
  constructor(
    private firebaseConfigService: FirebaseConfigService
  ) {
    this.initializeFirebase();
  }

  private initializeFirebase() {
    if (!this.firebaseConfigService.enabled) {
      // Firebase disabled - use simulation mode
      return;
    }

    const appOptions = this.firebaseConfigService.getAppOptions();
    this.firebaseApp = admin.initializeApp(appOptions);
  }
}
```

## Security Best Practices

1. **Use Environment Variables**: Store service account JSON in environment variables
2. **Restrict Service Account**: Limit service account permissions to Firebase Messaging
3. **Rotate Keys**: Regularly rotate service account keys
4. **Use Secret Management**: In production, use proper secret management systems

## Development vs Production

### Development
- Set `FIREBASE_ENABLED=false` to disable Firebase during testing
- Use simulation mode for push notifications

### Production
- Use `FIREBASE_SERVICE_ACCOUNT` with JSON string from secret management
- Enable Firebase with `FIREBASE_ENABLED=true`

## Troubleshooting

### Common Issues

1. **JSON Format**: Ensure service account JSON is properly formatted and escaped
2. **Permissions**: Ensure service account has Firebase Messaging permissions
3. **Project ID**: Verify project ID matches your Firebase project

### Error Messages

- `"FIREBASE_SERVICE_ACCOUNT is required when Firebase is enabled"`: Set the service account JSON string
- `"Invalid FIREBASE_SERVICE_ACCOUNT JSON format"`: Check JSON format and escaping
- `"Service account must include projectId"`: Ensure project ID is included in service account

## Example Configuration

```bash
# .env file
FIREBASE_ENABLED=true
FIREBASE_SERVICE_ACCOUNT='{"type":"service_account","project_id":"your-project-id","private_key_id":"key-id","private_key":"-----BEGIN PRIVATE KEY-----\nYOUR_PRIVATE_KEY\n-----END PRIVATE KEY-----\n","client_email":"firebase-adminsdk-xyz@your-project.iam.gserviceaccount.com","client_id":"123456789","auth_uri":"https://accounts.google.com/o/oauth2/auth","token_uri":"https://oauth2.googleapis.com/token","auth_provider_x509_cert_url":"https://www.googleapis.com/oauth2/v1/certs","client_x509_cert_url":"https://www.googleapis.com/robot/v1/metadata/x509/firebase-adminsdk-xyz%40your-project.iam.gserviceaccount.com"}'
```

## Module Integration

The Firebase configuration is automatically integrated into the notification module:

```typescript
@Module({
  imports: [
    FirebaseConfigModule,
    // other imports
  ],
  providers: [PushService],
})
export class NotificationModule {}
```

This ensures the Firebase configuration is available to the push notification service.
