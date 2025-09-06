import { Injectable } from '@nestjs/common';
import { PaymentGateway, PaymentStatus } from '@shared/enums/payment.enum';

export interface GatewayPaymentInfo {
  gatewayPaymentId: string;
  status: PaymentStatus;
  rawResponse: any;
}

@Injectable()
export class GatewayResponseHandler {
  extractPaymentInfo(gateway: PaymentGateway, response: any): GatewayPaymentInfo {
    switch (gateway) {
      case PaymentGateway.RAZORPAY:
        return this.handleRazorpayResponse(response);
      case PaymentGateway.CASHFREE:
        return this.handleCashfreeResponse(response);
      case PaymentGateway.DEMO:
        return this.handleDemoResponse(response);
      default:
        throw new Error(`Unsupported gateway: ${gateway}`);
    }
  }

  extractWebhookInfo(gateway: PaymentGateway, webhookData: any): GatewayPaymentInfo {
    switch (gateway) {
      case PaymentGateway.RAZORPAY:
        return {
          gatewayPaymentId: webhookData.payload?.payment?.entity?.id || webhookData.id,
          status: this.mapRazorpayStatus(webhookData.payload?.payment?.entity?.status || webhookData.status),
          rawResponse: webhookData,
        };
      case PaymentGateway.CASHFREE:
        return {
          gatewayPaymentId: webhookData.cf_payment_id || webhookData.order_id,
          status: this.mapCashfreeStatus(webhookData.data?.payment_status || webhookData.payment_status),
          rawResponse: webhookData,
        };
      case PaymentGateway.DEMO:
        return {
          gatewayPaymentId: webhookData.payment_id || webhookData.id,
          status: this.mapDemoStatus(webhookData.status),
          rawResponse: webhookData,
        };
      default:
        throw new Error(`Unsupported gateway: ${gateway}`);
    }
  }

  private handleRazorpayResponse(response: any): GatewayPaymentInfo {
    return {
      gatewayPaymentId: response.id,
      status: this.mapRazorpayStatus(response.status || 'created'),
      rawResponse: response,
    };
  }

  private handleCashfreeResponse(response: any): GatewayPaymentInfo {
    return {
      gatewayPaymentId: response.cf_payment_id || response.order_id,
      status: this.mapCashfreeStatus(response.payment_status || 'INITIALIZED'),
      rawResponse: response,
    };
  }

  private handleDemoResponse(response: any): GatewayPaymentInfo {
    return {
      gatewayPaymentId: response.id,
      status: this.mapDemoStatus(response.status),
      rawResponse: response,
    };
  }

  private mapRazorpayStatus(status: string): PaymentStatus {
    const mapping: Record<string, PaymentStatus> = {
      created: PaymentStatus.PENDING,
      authorized: PaymentStatus.SUCCESS,
      captured: PaymentStatus.SUCCESS,
      refunded: PaymentStatus.REFUNDED,
      failed: PaymentStatus.FAILED,
    };
    return mapping[status] || PaymentStatus.FAILED;
  }

  private mapCashfreeStatus(status: string): PaymentStatus {
    const mapping: Record<string, PaymentStatus> = {
      INITIALIZED: PaymentStatus.PENDING,
      ACTIVE: PaymentStatus.PENDING,
      SUCCESS: PaymentStatus.SUCCESS,
      FAILED: PaymentStatus.FAILED,
      CANCELLED: PaymentStatus.FAILED,
    };
    return mapping[status] || PaymentStatus.FAILED;
  }

  private mapDemoStatus(status: string): PaymentStatus {
    const mapping: Record<string, PaymentStatus> = {
      pending: PaymentStatus.PENDING,
      success: PaymentStatus.SUCCESS,
      failed: PaymentStatus.FAILED,
      refunded: PaymentStatus.REFUNDED,
      expired: PaymentStatus.EXPIRED,
    };
    return mapping[status] || PaymentStatus.FAILED;
  }
}
