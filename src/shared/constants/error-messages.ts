import { ErrorCodes } from './error-codes';

export const ErrorMessages: Record<number, string> = {
  [ErrorCodes.MAX_TIMEOUT]: 'TIMEOUT',

  // Wallet error messages
  [ErrorCodes.WALLET_NOT_FOUND]: 'Wallet not found',
  [ErrorCodes.WALLET_NOT_ACTIVE]: 'Wallet is not active',
  [ErrorCodes.INSUFFICIENT_BALANCE]: 'Insufficient balance',
};
