import { AuthMethod } from '@shared/enums/user-enums';

export interface IToken {
  id: string;
  email?: string;
  phone?: string;
  role: string;
  authMethod: AuthMethod;
  iat?: number;
  exp?: number;
}
