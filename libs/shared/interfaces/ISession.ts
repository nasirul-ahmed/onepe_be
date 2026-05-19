export interface ISession {
  userId: string;
  sessionId: string;
  role: string;
  phone: string;
  tokenVersion: number;
  deviceInfo?: {
    fingerprint?: string;
    ip?: string;
    platform?: string;
    userAgent?: string;
  };
  createdAt: number;
}
