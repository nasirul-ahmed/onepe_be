import { Request } from 'express';
import { IToken } from 'src/modules/auth/interfaces/token.interface';

export interface AuthenticatedRequest extends Request {
  authUser?: IToken;
}
