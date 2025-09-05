import { ErrorCodes } from './error-codes';

export const ErrorMessages: Record<number, string> = {
  [ErrorCodes.MAX_TIMEOUT]: 'Request timeout exceeded',
  [ErrorCodes.INVALID_REQUEST]: 'Invalid request format',

  // Notification error messages
  [ErrorCodes.NOTIFICATION_NOT_FOUND]: 'Notification not found',
  [ErrorCodes.NOTIFICATION_CHANNEL_DISABLED]: 'Notification channel is disabled for this user',
  [ErrorCodes.NOTIFICATION_PAYLOAD_INVALID]: 'Invalid notification payload provided',
  [ErrorCodes.NOTIFICATION_JOB_INVALID]: 'Invalid notification job type',
  [ErrorCodes.NOTIFICATION_USER_NOT_FOUND]: 'User not found for notification',
  [ErrorCodes.NOTIFICATION_CHANNEL_NOT_SUPPORTED]: 'Notification channel is not supported',
  [ErrorCodes.NOTIFICATION_FIREBASE_NOT_INITIALIZED]: 'Firebase service is not available',

  // User error messages
  [ErrorCodes.USER_NOT_FOUND]: 'User not found',
  [ErrorCodes.USER_NOT_ACTIVE]: 'User account is not active',

  // Wallet error messages
  [ErrorCodes.WALLET_NOT_FOUND]: 'Wallet not found',
  [ErrorCodes.WALLET_NOT_ACTIVE]: 'Wallet is not active',
  [ErrorCodes.INSUFFICIENT_BALANCE]: 'Insufficient balance',

  // Auth error messages
  [ErrorCodes.UNAUTHORIZED]: 'Authentication required',
  [ErrorCodes.TOKEN_EXPIRED]: 'Authentication token has expired',
  [ErrorCodes.INVALID_CREDENTIALS]: 'Invalid login credentials',
  [ErrorCodes.OTP_EXPIRED]: 'OTP has expired',
  [ErrorCodes.OTP_INVALID]: 'Invalid OTP provided',

  // Banner error messages
  [ErrorCodes.BANNER_NOT_FOUND]: 'Banner not found',
  [ErrorCodes.BANNER_INVALID_POSITION]: 'Invalid banner position specified',
  [ErrorCodes.BANNER_INVALID_TYPE]: 'Invalid banner type specified',
  [ErrorCodes.BANNER_INVALID_DATES]: 'Invalid banner start or end date',
  [ErrorCodes.BANNER_ALREADY_ACTIVE]: 'Banner is already active',
  [ErrorCodes.BANNER_CREATION_FAILED]: 'Failed to create banner',
  [ErrorCodes.BANNER_UPDATE_FAILED]: 'Failed to update banner',
  [ErrorCodes.BANNER_DELETE_FAILED]: 'Failed to delete banner',
  [ErrorCodes.BANNER_INVALID_PRIORITY]: 'Invalid banner priority value',
  [ErrorCodes.BANNER_INVALID_IMAGE_URL]: 'Invalid image URL provided',

  // Upload error messages
  [ErrorCodes.UPLOAD_FILE_TOO_LARGE]: 'File size exceeds maximum allowed limit',
  [ErrorCodes.UPLOAD_INVALID_FILE_TYPE]: 'File type is not allowed',
  [ErrorCodes.UPLOAD_INVALID_FILE_EXTENSION]: 'Invalid file extension',
  [ErrorCodes.UPLOAD_S3_ERROR]: 'Failed to upload file to storage',
  [ErrorCodes.UPLOAD_FILE_PROCESSING_ERROR]: 'Error processing uploaded file',
  [ErrorCodes.UPLOAD_PRESIGNED_URL_ERROR]: 'Failed to generate presigned URL',
  [ErrorCodes.UPLOAD_DELETE_ERROR]: 'Failed to delete file from storage',
  [ErrorCodes.UPLOAD_BUCKET_NOT_FOUND]: 'Storage bucket not found',

  // Firebase error messages
  [ErrorCodes.FIREBASE_NOT_INITIALIZED]: 'Firebase service is not initialized',
  [ErrorCodes.FIREBASE_INVALID_CONFIG]: 'Firebase configuration is invalid',
  [ErrorCodes.FIREBASE_SEND_ERROR]: 'Failed to send Firebase message',
  [ErrorCodes.FIREBASE_TOKEN_INVALID]: 'Invalid Firebase registration token',
  [ErrorCodes.FIREBASE_PROJECT_NOT_FOUND]: 'Firebase project not found',
  [ErrorCodes.FIREBASE_CREDENTIALS_INVALID]: 'Invalid Firebase credentials',
  [ErrorCodes.FIREBASE_SERVICE_UNAVAILABLE]: 'Firebase service is temporarily unavailable',
  [ErrorCodes.FIREBASE_QUOTA_EXCEEDED]: 'Firebase quota exceeded',
};
