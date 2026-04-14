export interface IJWTConfigOptions {
  secret: string;
  refreshSecret: string;
  validity: string;
  refreshValidity: string;
  adminSecret?: string;
  disableDupCheck?: boolean;
}
