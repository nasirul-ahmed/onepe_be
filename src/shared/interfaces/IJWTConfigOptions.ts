export interface IJWTConfigOptions {
  secret: string;
  validity: string;
  adminSecret?: string;
  disableDupCheck?: boolean;
}
