export interface Contact {
  name?: string;
  phone: string;
  operator?: string;
  circle?: string;
  timestamp?: number;
  isDue?: boolean;
  lastRechargedAt?: Date | string;
  createdAt?: Date;
}
