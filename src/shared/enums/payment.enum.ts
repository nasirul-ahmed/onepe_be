export enum PaymentGateway {
  RAZORPAY = 'razorpay',
  CASHFREE = 'cashfree',
  /** Simulated gateway for local demos and tests. Never registered when NODE_ENV=production. */
  DEMO = 'demo',
}

export enum PaymentStatus {
  PENDING = 'pending',
  SUCCESS = 'success',
  FAILED = 'failed',
  REFUNDED = 'refunded',
  EXPIRED = 'expired',
}
