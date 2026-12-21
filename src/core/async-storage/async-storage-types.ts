export enum TransportTypeEnum {
  HTTP = 'HTTP',
  TCP = 'TCP',
  GRPC = 'GRPC',
}

export interface IAsyncStorageData {
  requestId: string;
  action: string;
  variables?: Record<string, any>;
  transport: TransportTypeEnum;
  kind: string;
  country: string;
  browser: string;
  deviceType: string;
  os: string;
  platform: string;
  source: string;
  userAgent: string;
  ip: string;
  fingerprint?: string;
}
