export enum UserRole {
  USER = 'user',
  CMS = 'cms',
}

export enum UserStatus {
  ACTIVE = 'active',
  INACTIVE = 'inactive',
  SUSPENDED = 'suspended',
  PENDING_VERIFICATION = 'pending_verification',
}

export enum AuthMethod {
  EMAIL = 'email',
  MOBILE = 'mobile',
  BOTH = 'both',
}
