export interface ISession {
  userId: string;
  sessionId: string;
  role: string;
  tokenVersion: number;
  deviceInfo?: {
    fingerprint?: string;
    ip?: string;
    platform?: string;
    userAgent?: string;
  };
  createdAt: number;
}
