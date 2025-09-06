# Payment Module Implementation Guide

## How to Use the Payment Module

This guide explains how to work with the payment module architecture in practice, with real examples and code snippets.

## Quick Start

### 1. Basic Payment Creation

```typescript
// In your controller or service
import { PaymentsService } from '@modules/payments/services/payments.service';
import { CreatePaymentDto } from '@modules/payments/dto/create-payment.dto';
import { PaymentGateway } from '@shared/enums/payment.enum';

@Controller('orders')
export class OrdersController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post(':id/payment')
  async createPayment(@Param('id') orderId: string, @Body() paymentData: any) {
    const createPaymentDto: CreatePaymentDto = {
      transactionId: `order_${orderId}_${Date.now()}`,
      userId: paymentData.userId,
      amount: paymentData.amount,
      currency: 'INR',
      gateway: PaymentGateway.RAZORPAY, // or CASHFREE, DEMO
      description: `Payment for order ${orderId}`,
      callbackUrl: `${process.env.APP_URL}/payments/callback`,
      webhookUrl: `${process.env.APP_URL}/webhooks/payments`,
    };

    try {
      const payment = await this.paymentsService.create(createPaymentDto);
      return {
        success: true,
        paymentId: payment.id,
        gatewayPaymentId: payment.gatewayPaymentId,
        status: payment.status,
      };
    } catch (error) {
      return {
        success: false,
        error: error.message,
      };
    }
  }
}
```

### 2. Webhook Handling

```typescript
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('payments/razorpay')
  async handleRazorpayWebhook(@Req() req: Request) {
    try {
      const webhookData = {
        payload: req.body,
        signature: req.headers['x-razorpay-signature'],
        rawBody: JSON.stringify(req.body),
      };

      const updatedPayment = await this.paymentsService.processWebhook(
        PaymentGateway.RAZORPAY,
        webhookData,
      );

      return { success: true, paymentId: updatedPayment.id };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }

  @Post('payments/cashfree')
  async handleCashfreeWebhook(@Req() req: Request) {
    try {
      const webhookData = {
        payload: req.body,
        signature: req.headers['x-cashfree-signature'],
        rawBody: JSON.stringify(req.body),
      };

      const updatedPayment = await this.paymentsService.processWebhook(
        PaymentGateway.CASHFREE,
        webhookData,
      );

      return { success: true, paymentId: updatedPayment.id };
    } catch (error) {
      return { success: false, error: error.message };
    }
  }
}
```

### 3. Payment Verification

```typescript
@Get('payments/:id/verify')
async verifyPayment(@Param('id') paymentId: string) {
  try {
    const payment = await this.paymentsService.findById(paymentId);
    
    if (!payment) {
      return { success: false, error: 'Payment not found' };
    }

    const verificationResult = await this.paymentsService.verifyPayment(
      payment.gateway,
      payment.gatewayPaymentId,
    );

    return {
      success: true,
      verified: verificationResult.verified,
      status: verificationResult.status,
    };
  } catch (error) {
    return { success: false, error: error.message };
  }
}
```

## Advanced Usage

### 1. Adding a New Payment Provider

To add a new payment provider (e.g., PayPal), follow these steps:

#### Step 1: Create Provider Class

```typescript
// src/modules/payments/providers/paypal.provider.ts
import { Injectable } from '@nestjs/common';
import { BasePaymentProvider } from './base-payment.provider';
import { CreatePaymentDto } from '../dto/create-payment.dto';
import { ProcessWebhookDto } from '../dto/process-webhook.dto';

export interface PayPalPaymentResponse {
  id: string;
  status: string;
  links: Array<{ href: string; rel: string; method: string }>;
}

@Injectable()
export class PayPalProvider extends BasePaymentProvider {
  async createPayment<T = PayPalPaymentResponse>(
    createPaymentDto: CreatePaymentDto,
  ): Promise<T> {
    // PayPal API integration
    const paypalOrder = {
      intent: 'CAPTURE',
      purchase_units: [{
        amount: {
          currency_code: createPaymentDto.currency,
          value: createPaymentDto.amount.toString(),
        },
      }],
    };

    const response = await this.callPayPalAPI('/v2/checkout/orders', paypalOrder);
    return response as T;
  }

  async verifyPayment<T = any>(paymentId: string): Promise<T> {
    const response = await this.callPayPalAPI(`/v2/checkout/orders/${paymentId}`);
    return response as T;
  }

  async processWebhook<T = any>(webhookData: ProcessWebhookDto): Promise<T> {
    // Verify PayPal webhook signature
    const isValid = this.verifyPayPalWebhook(webhookData);
    if (!isValid) {
      throw new Error('Invalid webhook signature');
    }

    return webhookData.payload as T;
  }

  private async callPayPalAPI(endpoint: string, data?: any) {
    // PayPal API implementation
  }

  private verifyPayPalWebhook(webhookData: ProcessWebhookDto): boolean {
    // PayPal webhook verification logic
    return true;
  }
}
```

#### Step 2: Add to Payment Gateway Enum

```typescript
// src/shared/enums/payment.enum.ts
export enum PaymentGateway {
  RAZORPAY = 'RAZORPAY',
  CASHFREE = 'CASHFREE',
  PAYPAL = 'PAYPAL', // Add new gateway
  DEMO = 'DEMO',
}
```

#### Step 3: Update Factory

```typescript
// src/modules/payments/factories/payment-provider.factory.ts
import { PayPalProvider } from '../providers/paypal.provider';

@Injectable()
export class PaymentProviderFactory {
  constructor(
    private readonly razorpayProvider: RazorpayProvider,
    private readonly cashfreeProvider: CashfreeProvider,
    private readonly paypalProvider: PayPalProvider, // Add injection
    private readonly demoProvider: DemoPaymentProvider,
  ) {
    this.initializeProviders();
  }

  private initializeProviders(): void {
    this.providers.set(PaymentGateway.RAZORPAY, this.razorpayProvider);
    this.providers.set(PaymentGateway.CASHFREE, this.cashfreeProvider);
    this.providers.set(PaymentGateway.PAYPAL, this.paypalProvider); // Register
    this.providers.set(PaymentGateway.DEMO, this.demoProvider);
  }
}
```

#### Step 4: Update Response Handler

```typescript
// src/modules/payments/handlers/gateway-response.handler.ts
extractPaymentInfo(gateway: PaymentGateway, gatewayResponse: any): GatewayPaymentInfo {
  switch (gateway) {
    case PaymentGateway.RAZORPAY:
      return this.handleRazorpayResponse(gatewayResponse);
    case PaymentGateway.CASHFREE:
      return this.handleCashfreeResponse(gatewayResponse);
    case PaymentGateway.PAYPAL:
      return this.handlePayPalResponse(gatewayResponse); // Add handler
    case PaymentGateway.DEMO:
      return this.handleDemoResponse(gatewayResponse);
    default:
      throw new Error(`Unsupported gateway: ${gateway}`);
  }
}

private handlePayPalResponse(response: PayPalPaymentResponse): GatewayPaymentInfo {
  return {
    gatewayPaymentId: response.id,
    status: this.mapPayPalStatus(response.status),
    rawResponse: response,
  };
}

private mapPayPalStatus(status: string): PaymentStatus {
  switch (status) {
    case 'COMPLETED':
      return PaymentStatus.SUCCESS;
    case 'CANCELLED':
      return PaymentStatus.FAILED;
    case 'PENDING':
      return PaymentStatus.PENDING;
    default:
      return PaymentStatus.FAILED;
  }
}
```

#### Step 5: Update Module

```typescript
// src/modules/payments/payments.module.ts
import { PayPalProvider } from './providers/paypal.provider';

@Module({
  providers: [
    PaymentsService,
    WebhookService,
    PaymentProviderFactory,
    PaymentOperationsStrategy,
    GatewayResponseHandler,
    RazorpayProvider,
    CashfreeProvider,
    PayPalProvider, // Add to providers
    DemoPaymentProvider,
  ],
})
export class PaymentsModule {}
```

### 2. Custom Payment Operations

To add custom payment operations (e.g., partial refunds, payment splitting):

```typescript
// Extend the strategy with custom operations
@Injectable()
export class PaymentOperationsStrategy {
  // ... existing methods

  async processPartialRefund(
    gateway: PaymentGateway,
    paymentId: string,
    amount: number,
    reason?: string,
  ): Promise<GatewayRefundInfo> {
    const provider = this.providerFactory.getProvider(gateway);
    
    // Check if provider supports partial refunds
    if (!this.supportsPartialRefunds(provider)) {
      throw new Error(`${gateway} does not support partial refunds`);
    }

    const refundResponse = await provider.refundPayment(paymentId, amount, reason);
    
    return this.responseHandler.extractRefundInfo(gateway, refundResponse);
  }

  async splitPayment(
    createPaymentDto: CreatePaymentDto,
    splits: Array<{ merchantId: string; amount: number }>,
  ): Promise<GatewayPaymentInfo> {
    const provider = this.providerFactory.getProvider(createPaymentDto.gateway);
    
    // Extend DTO for split payments
    const splitPaymentDto = {
      ...createPaymentDto,
      splits,
    };

    const gatewayResponse = await provider.createPayment(splitPaymentDto);
    
    return this.responseHandler.extractPaymentInfo(
      createPaymentDto.gateway,
      gatewayResponse,
    );
  }
}
```

### 3. Custom Response Processing

To add custom response processing logic:

```typescript
// Extend the handler with custom processors
@Injectable()
export class GatewayResponseHandler {
  // ... existing methods

  extractSubscriptionInfo(
    gateway: PaymentGateway,
    gatewayResponse: any,
  ): GatewaySubscriptionInfo {
    switch (gateway) {
      case PaymentGateway.RAZORPAY:
        return this.handleRazorpaySubscription(gatewayResponse);
      case PaymentGateway.CASHFREE:
        return this.handleCashfreeSubscription(gatewayResponse);
      default:
        throw new Error(`Subscription not supported for ${gateway}`);
    }
  }

  extractRefundInfo(
    gateway: PaymentGateway,
    gatewayResponse: any,
  ): GatewayRefundInfo {
    switch (gateway) {
      case PaymentGateway.RAZORPAY:
        return this.handleRazorpayRefund(gatewayResponse);
      case PaymentGateway.CASHFREE:
        return this.handleCashfreeRefund(gatewayResponse);
      default:
        throw new Error(`Refund processing not supported for ${gateway}`);
    }
  }
}
```

## Testing Strategies

### 1. Unit Testing

```typescript
// Test individual components
describe('PaymentProviderFactory', () => {
  let factory: PaymentProviderFactory;
  
  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        PaymentProviderFactory,
        { provide: RazorpayProvider, useValue: mockRazorpayProvider },
        { provide: CashfreeProvider, useValue: mockCashfreeProvider },
        { provide: DemoPaymentProvider, useValue: mockDemoProvider },
      ],
    }).compile();

    factory = module.get<PaymentProviderFactory>(PaymentProviderFactory);
  });

  it('should return correct provider for gateway', () => {
    const provider = factory.getProvider(PaymentGateway.RAZORPAY);
    expect(provider).toBe(mockRazorpayProvider);
  });

  it('should throw error for invalid gateway', () => {
    expect(() => factory.getProvider('INVALID' as PaymentGateway))
      .toThrow('Payment provider INVALID is not available');
  });
});
```

### 2. Integration Testing

```typescript
// Test pattern interactions
describe('Payment Flow Integration', () => {
  let paymentsService: PaymentsService;
  let operationsStrategy: PaymentOperationsStrategy;
  
  beforeEach(async () => {
    const module = await Test.createTestingModule({
      imports: [PaymentsModule],
    }).compile();

    paymentsService = module.get<PaymentsService>(PaymentsService);
    operationsStrategy = module.get<PaymentOperationsStrategy>(PaymentOperationsStrategy);
  });

  it('should create payment through full flow', async () => {
    const createPaymentDto = {
      transactionId: 'test-123',
      userId: 'user-456',
      amount: 1000,
      gateway: PaymentGateway.DEMO,
      currency: 'INR',
    };

    const payment = await paymentsService.create(createPaymentDto);
    
    expect(payment).toBeDefined();
    expect(payment.status).toBe(PaymentStatus.SUCCESS);
    expect(payment.gatewayPaymentId).toBeDefined();
  });
});
```

### 3. E2E Testing

```typescript
// Test complete user flows
describe('Payment E2E', () => {
  let app: INestApplication;

  beforeEach(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  it('should handle complete payment flow', async () => {
    // 1. Create payment
    const createResponse = await request(app.getHttpServer())
      .post('/payments')
      .send({
        transactionId: 'e2e-test-123',
        userId: 'user-456',
        amount: 1000,
        gateway: 'DEMO',
        currency: 'INR',
      })
      .expect(201);

    expect(createResponse.body.gatewayPaymentId).toBeDefined();

    // 2. Simulate webhook
    const webhookResponse = await request(app.getHttpServer())
      .post('/webhooks/payments/demo')
      .send({
        event: 'payment.success',
        payment_id: createResponse.body.gatewayPaymentId,
      })
      .expect(200);

    // 3. Verify payment
    const verifyResponse = await request(app.getHttpServer())
      .post(`/payments/${createResponse.body.id}/verify`)
      .expect(200);

    expect(verifyResponse.body.verified).toBe(true);
  });
});
```

## Development Workflow

### 1. Using Demo Provider for Development

```typescript
// Set up demo provider for local development
const createTestPayment = async () => {
  // Configure demo provider success rate
  await fetch('http://localhost:3000/payments/demo/success-rate/1.0', {
    method: 'POST',
  });

  // Create payment
  const payment = await fetch('http://localhost:3000/payments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      transactionId: `dev-test-${Date.now()}`,
      userId: 'dev-user',
      amount: 1000,
      gateway: 'DEMO',
      currency: 'INR',
      description: 'Development test payment',
    }),
  });

  return payment.json();
};
```

### 2. Environment Configuration

```typescript
// config/payments.config.ts
export const getPaymentConfig = () => ({
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID,
    keySecret: process.env.RAZORPAY_KEY_SECRET,
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET,
    baseUrl: process.env.RAZORPAY_BASE_URL || 'https://api.razorpay.com',
  },
  cashfree: {
    appId: process.env.CASHFREE_APP_ID,
    secretKey: process.env.CASHFREE_SECRET_KEY,
    webhookSecret: process.env.CASHFREE_WEBHOOK_SECRET,
    baseUrl: process.env.CASHFREE_BASE_URL || 'https://api.cashfree.com',
  },
  demo: {
    enabled: process.env.NODE_ENV === 'development',
    successRate: parseFloat(process.env.DEMO_SUCCESS_RATE || '0.9'),
  },
});
```

### 3. Monitoring Integration

```typescript
// Add custom monitoring
@Injectable()
export class PaymentMonitoringService {
  constructor(private readonly monitoringService: MonitoringService) {}

  trackPaymentCreated(payment: Payment, duration: number) {
    this.monitoringService.histogram('payment_creation_duration', duration, {
      gateway: payment.gateway,
      status: payment.status,
    });

    this.monitoringService.counter('payments_created_total', 1, {
      gateway: payment.gateway,
    });
  }

  trackPaymentFailed(gateway: PaymentGateway, error: Error) {
    this.monitoringService.counter('payments_failed_total', 1, {
      gateway,
      error_type: error.constructor.name,
    });
  }
}
```

## Best Practices

### 1. Error Handling

```typescript
// Implement consistent error handling
export class PaymentError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly gateway?: PaymentGateway,
    public readonly transactionId?: string,
  ) {
    super(message);
    this.name = 'PaymentError';
  }
}

// Usage in services
try {
  const payment = await this.createPayment(dto);
  return payment;
} catch (error) {
  if (error instanceof PaymentError) {
    // Handle payment-specific errors
    this.logger.error(`Payment error: ${error.message}`, {
      code: error.code,
      gateway: error.gateway,
      transactionId: error.transactionId,
    });
  } else {
    // Handle unexpected errors
    this.logger.error(`Unexpected error: ${error.message}`);
  }
  throw error;
}
```

### 2. Configuration Management

```typescript
// Use environment-specific configurations
@Injectable()
export class PaymentConfigService {
  get isProduction(): boolean {
    return process.env.NODE_ENV === 'production';
  }

  get availableGateways(): PaymentGateway[] {
    const gateways = [];
    
    if (this.razorpay.enabled) gateways.push(PaymentGateway.RAZORPAY);
    if (this.cashfree.enabled) gateways.push(PaymentGateway.CASHFREE);
    if (!this.isProduction) gateways.push(PaymentGateway.DEMO);
    
    return gateways;
  }
}
```

### 3. Security Considerations

```typescript
// Implement proper webhook validation
async validateWebhook(
  gateway: PaymentGateway,
  payload: any,
  signature: string,
): Promise<boolean> {
  const provider = this.providerFactory.getProvider(gateway);
  
  // Each provider handles its own signature validation
  return provider.validateWebhookSignature(signature, payload);
}

// Sanitize error responses
private sanitizeError(error: any): any {
  // Remove sensitive information from error responses
  const sanitized = { ...error };
  delete sanitized.config;
  delete sanitized.request;
  delete sanitized.response?.config;
  return sanitized;
}
```

This implementation guide provides practical examples for working with the payment module architecture effectively while maintaining security, performance, and maintainability.
