export const ErrorCodes = {
  INTERNAL_SERVER_ERROR: 500,
  MAX_TIMEOUT: 2006,
  INVALID_REQUEST: 2007,
};

export type ErrorCode = (typeof ErrorCodes)[keyof typeof ErrorCodes];
