import { Request } from 'express';
import { AuthUser } from './AuthUser';

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser
}
