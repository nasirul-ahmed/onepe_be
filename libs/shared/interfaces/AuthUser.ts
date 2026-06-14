import { AuthMethod } from '@shared/enums/user-enums';

export interface AuthUser {
  id: string;
  sessionId: string;
  role: string;
  phone: string;
  isAdmin?: boolean;
  authMethod?: AuthMethod;
}
