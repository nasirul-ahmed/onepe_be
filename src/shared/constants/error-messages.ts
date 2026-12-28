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
  [ErrorCodes.HOLD_STATE_CONFLICT]: 'The transaction already ended in a different state',
  [ErrorCodes.LEDGER_INVARIANT_VIOLATION]: 'Ledger entry already exists for this operation',

  // Auth error messages
  [ErrorCodes.UNAUTHORIZED]: 'Authentication required',
  [ErrorCodes.TOKEN_EXPIRED]: 'Authentication token has expired',
  [ErrorCodes.INVALID_CREDENTIALS]: 'Invalid login credentials',
  [ErrorCodes.OTP_EXPIRED]: 'OTP has expired',
  [ErrorCodes.OTP_INVALID]: 'Invalid OTP provided',
  [ErrorCodes.SESSION_NOT_FOUND]: 'Session not found',
  [ErrorCodes.TOO_MANY_OTP_ATTEMPTS]: 'Too many OTP request attempts. Please wait for few minutes before trying again.',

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
  [ErrorCodes.DEVICE_NOT_FOUND]: 'DEVICE_NOT_FOUND',

  // Recharge Plans  error messages
  [ErrorCodes.PLAN_NOT_FOUND]: 'Plan not found',
  [ErrorCodes.OPERATOR_NOT_FOUND]: 'Operator not found',
  [ErrorCodes.CIRCLE_NOT_FOUND]: 'Circle not found',
  [ErrorCodes.INVALID_PLAN_DATA]: 'Invalid plan data provided',
  [ErrorCodes.BULK_UPLOAD_FAILED]: 'Bulk plan upload failed',

  // Payment errors
  [ErrorCodes.PAYMENT_NOT_FOUND]: 'Payment not found',
  [ErrorCodes.INVALID_PAYMENT_GATEWAY]: 'Invalid payment gateway',
  [ErrorCodes.PAYMENT_NOT_SUCCESSFUL]: 'Payment is not successful',
  [ErrorCodes.REFUND_AMOUNT_EXCEEDS_PAYMENT]: 'Refund amount exceeds payment amount',
  [ErrorCodes.WEBHOOK_SIGNATURE_INVALID]: 'Webhook signature is invalid',
  [ErrorCodes.PAYMENT_ALREADY_PROCESSED]: 'Payment has already been processed',
  [ErrorCodes.PAYMENT_CREATION_FAILED]: 'Failed to create payment',
  [ErrorCodes.PAYMENT_VERIFICATION_FAILED]: 'Failed to verify payment',
  [ErrorCodes.PAYMENT_REFUND_FAILED]: 'Failed to process refund',

  // Transaction errors
  [ErrorCodes.PAYMENT_TRANSACTION_NOT_FOUND]: 'Transaction not found',
  [ErrorCodes.PAYMENT_TRANSACTION_ALREADY_COMPLETED]: 'Transaction already completed',
  [ErrorCodes.PAYMENT_TRANSACTION_AMOUNT_MISMATCH]: 'Transaction amount mismatch',
  [ErrorCodes.PAYMENT_TRANSACTION_INVALID_STATUS]: 'Transaction has invalid status',

  // Gateway-specific errors
  [ErrorCodes.RAZORPAY_ERROR]: 'Razorpay payment error',
  [ErrorCodes.CASHFREE_ERROR]: 'Cashfree payment error',
  [ErrorCodes.PAYTM_ERROR]: 'Paytm payment error',

  // Validation errors
  [ErrorCodes.VALIDATION_ERROR]: 'Validation failed',
  [ErrorCodes.INVALID_AMOUNT]: 'Invalid amount specified',
  [ErrorCodes.INVALID_CURRENCY]: 'Invalid currency specified',

  // System errors
  [ErrorCodes.DATABASE_ERROR]: 'Database operation failed',
  [ErrorCodes.CACHE_ERROR]: 'Cache operation failed',
  [ErrorCodes.NETWORK_ERROR]: 'Network operation failed',

  // CMS (Phase B)
  [ErrorCodes.CMS_INVALID_CREDENTIALS]: 'Invalid email or password',
  [ErrorCodes.CMS_ACCOUNT_LOCKED]: 'Too many failed attempts. Try again later.',
  [ErrorCodes.CMS_TOTP_INVALID]: 'Invalid authentication code',
  [ErrorCodes.CMS_TOTP_ALREADY_ENROLLED]: 'Two-factor authentication is already set up',
  [ErrorCodes.CMS_CHALLENGE_INVALID]: 'Sign-in step expired. Start again.',
  [ErrorCodes.CMS_SESSION_INVALID]: 'Session expired. Sign in again.',
  [ErrorCodes.CMS_FORBIDDEN]: 'Your role does not allow this action',
  [ErrorCodes.CMS_USER_EXISTS]: 'A CMS user with this email already exists',
  [ErrorCodes.CMS_USER_NOT_FOUND]: 'CMS user not found',
  [ErrorCodes.CMS_SELF_CHANGE_FORBIDDEN]: 'You cannot change your own role, status or two-factor setup here',
  [ErrorCodes.CMS_LAST_SUPER_ADMIN]: 'At least one active super admin must remain',
  [ErrorCodes.CMS_ENTITY_NOT_FOUND]: 'Not found',
  [ErrorCodes.CMS_PAYMENT_CONFIG_RULE]: 'This change is not allowed',
  [ErrorCodes.CMS_PAYMENT_CONFIG_INVALID]: 'The configuration is not valid',
  [ErrorCodes.CMS_CUSTOMER_ACTION_RULE]: 'This action does not apply to this customer right now.',
  [ErrorCodes.CMS_MONEY_ACTION_RULE]: 'This money action cannot be done right now.',
  [ErrorCodes.CMS_BANK_CHECK_RULE]: 'This bank check cannot be saved.',
  [ErrorCodes.CMS_REWARD_RULE]: 'This reward setting cannot be saved.',
  [ErrorCodes.TOPUPS_UNAVAILABLE]: 'Adding money is temporarily unavailable. Please try again later.',
  [ErrorCodes.RECHARGES_UNAVAILABLE]: 'Recharges are temporarily unavailable. Please try again later.',
};
