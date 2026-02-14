import { Request } from 'express';
import { IToken } from './IToken';

export interface AuthenticatedRequest extends Request {
  authUser?: IToken;
}
