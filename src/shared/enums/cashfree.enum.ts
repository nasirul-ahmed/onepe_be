export enum CashfreeWebhookEvent {
  PAYMENT_SUCCESS = 'PAYMENT_SUCCESS_WEBHOOK',
  PAYMENT_FAILED = 'PAYMENT_FAILED_WEBHOOK',
  PAYMENT_USER_DROPPED = 'PAYMENT_USER_DROPPED_WEBHOOK',
  /** Refund processed (refund_status SUCCESS) or cancelled. Body: data.refund. */
  REFUND_STATUS = 'REFUND_STATUS_WEBHOOK',
  /** Cashfree refunded a payment on its own (e.g. a late success). Body: data.auto_refund. */
  AUTO_REFUND_STATUS = 'AUTO_REFUND_STATUS_WEBHOOK',
}
