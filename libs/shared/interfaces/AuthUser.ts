import { AuthMethod } from '@shared/enums/user-enums';

export interface AuthUser {
  id: string;
  email?: string;
  phone?: string;
  role: string;
  isAdmin: boolean;
  authMethod?: AuthMethod;
  tokenVersion?: number;
  iat?: number;
  exp?: number;
  extraData?: Record<string, any>;
}