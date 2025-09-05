# Payment Gateway Configuration

## Overview

This document explains the payment gateway configuration system for multiple payment providers including Razorpay and Cashfree.

## Supported Payment Providers

### 1. **Razorpay**
- **Type**: Full-stack payment solution
- **Supported**: Credit/Debit Cards, UPI, Net Banking, Wallets
- **Documentation**: [Razorpay Docs](https://razorpay.com/docs/)

### 2. **Cashfree**
- **Type**: Payment gateway and settlement platform
- **Supported**: All major payment methods in India
- **Documentation**: [Cashfree Docs](https://docs.cashfree.com/)

## Environment Configuration

### Required Environment Variables

```env
# Razorpay Configuration
RAZORPAY_KEY_ID=your_razorpay_key_id
RAZORPAY_KEY_SECRET=your_razorpay_key_secret
RAZORPAY_WEBHOOK_SECRET=your_razorpay_webhook_secret

# Cashfree Configuration
CASHFREE_APP_ID=your_cashfree_app_id
CASHFREE_SECRET_KEY=your_cashfree_secret_key
CASHFREE_WEBHOOK_SECRET=your_cashfree_webhook_secret
CASHFREE_BASE_URL=https://api.cashfree.com
```

### Environment Setup

1. **Development**:
   ```env
   CASHFREE_BASE_URL=https://sandbox.cashfree.com
   ```

2. **Production**:
   ```env
   CASHFREE_BASE_URL=https://api.cashfree.com
   ```

## Configuration Structure

### 1. **Razorpay Configuration**

```typescript
// src/configuration/payments/razorpay/configuration.ts
export interface IRazorpayConnectionOptions {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}
```

### 2. **Cashfree Configuration**

```typescript
// src/configuration/payments/cashfree/configuration.ts
export interface ICashfreeConnectionOptions {
  appId: string;
  secretKey: string;
  webhookSecret: string;
  baseUrl: string;
}
```

## Usage Examples

### 1. **Injecting Payment Configuration**

```typescript
import { Injectable } from '@nestjs/common';
import { PaymentsConfigService } from '@configuration/payments';

@Injectable()
export class PaymentService {
  constructor(private paymentsConfig: PaymentsConfigService) {}

  async processPayment(provider: 'razorpay' | 'cashfree', amount: number) {
    if (provider === 'razorpay') {
      const config = this.paymentsConfig.razorpay;
      // Use Razorpay SDK with config.keyId, config.keySecret
    }
    
    if (provider === 'cashfree') {
      const config = this.paymentsConfig.cashfree;
      // Use Cashfree SDK with config.appId, config.secretKey
    }
  }
}
```

### 2. **Checking Provider Availability**

```typescript
@Injectable()
export class PaymentService {
  constructor(private paymentsConfig: PaymentsConfigService) {}

  getAvailableProviders(): string[] {
    return this.paymentsConfig.enabledProviders;
    // Returns: ['razorpay', 'cashfree'] based on configuration
  }

  isProviderEnabled(provider: string): boolean {
    if (provider === 'razorpay') {
      return this.paymentsConfig.isRazorpayEnabled;
    }
    if (provider === 'cashfree') {
      return this.paymentsConfig.isCashfreeEnabled;
    }
    return false;
  }
}
```

### 3. **Webhook Verification**

```typescript
@Controller('webhooks')
export class WebhookController {
  constructor(private paymentsConfig: PaymentsConfigService) {}

  @Post('razorpay')
  async handleRazorpayWebhook(@Body() body: any, @Headers() headers: any) {
    const signature = headers['x-razorpay-signature'];
    const isValid = this.paymentsConfig.validateWebhookSecret('razorpay', signature);
    
    if (!isValid) {
      throw new UnauthorizedException('Invalid webhook signature');
    }
    
    // Process webhook
  }

  @Post('cashfree')
  async handleCashfreeWebhook(@Body() body: any, @Headers() headers: any) {
    const signature = headers['x-cashfree-signature'];
    const isValid = this.paymentsConfig.validateWebhookSecret('cashfree', signature);
    
    if (!isValid) {
      throw new UnauthorizedException('Invalid webhook signature');
    }
    
    // Process webhook
  }
}
```

## Payment Flow Implementation

### 1. **Create Payment Order**

```typescript
@Injectable()
export class PaymentService {
  async createPaymentOrder(
    provider: 'razorpay' | 'cashfree',
    amount: number,
    currency: string = 'INR',
    orderId: string,
  ): Promise<IPaymentResponse> {
    try {
      if (provider === 'razorpay') {
        return await this.createRazorpayOrder(amount, currency, orderId);
      }
      
      if (provider === 'cashfree') {
        return await this.createCashfreeOrder(amount, currency, orderId);
      }
      
      throw new Error('Unsupported payment provider');
    } catch (error) {
      return {
        success: false,
        error: error.message,
      };
    }
  }

  private async createRazorpayOrder(amount: number, currency: string, orderId: string) {
    const config = this.paymentsConfig.razorpay;
    const Razorpay = require('razorpay');
    
    const instance = new Razorpay({
      key_id: config.keyId,
      key_secret: config.keySecret,
    });

    const order = await instance.orders.create({
      amount: amount * 100, // Razorpay expects amount in paisa
      currency,
      receipt: orderId,
    });

    return {
      success: true,
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
    };
  }

  private async createCashfreeOrder(amount: number, currency: string, orderId: string) {
    const config = this.paymentsConfig.cashfree;
    
    // Implement Cashfree order creation
    // Use config.appId, config.secretKey, config.baseUrl
    
    return {
      success: true,
      orderId,
      amount,
      currency,
    };
  }
}
```

### 2. **Payment Verification**

```typescript
@Injectable()
export class PaymentService {
  async verifyPayment(
    provider: 'razorpay' | 'cashfree',
    paymentData: any,
  ): Promise<boolean> {
    if (provider === 'razorpay') {
      return this.verifyRazorpayPayment(paymentData);
    }
    
    if (provider === 'cashfree') {
      return this.verifyCashfreePayment(paymentData);
    }
    
    return false;
  }

  private verifyRazorpayPayment(data: any): boolean {
    const crypto = require('crypto');
    const config = this.paymentsConfig.razorpay;
    
    const expectedSignature = crypto
      .createHmac('sha256', config.keySecret)
      .update(`${data.orderId}|${data.paymentId}`)
      .digest('hex');
      
    return expectedSignature === data.signature;
  }

  private verifyCashfreePayment(data: any): boolean {
    // Implement Cashfree payment verification
    return true;
  }
}
```

## Error Handling

### 1. **Configuration Validation**

```typescript
@Injectable()
export class PaymentService {
  constructor(private paymentsConfig: PaymentsConfigService) {
    this.validateConfiguration();
  }

  private validateConfiguration() {
    const enabledProviders = this.paymentsConfig.enabledProviders;
    
    if (enabledProviders.length === 0) {
      throw new Error('No payment providers configured');
    }

    console.log(`Enabled payment providers: ${enabledProviders.join(', ')}`);
  }
}
```

### 2. **Payment Error Handling**

```typescript
export enum PaymentErrorCode {
  INVALID_AMOUNT = 'INVALID_AMOUNT',
  PROVIDER_ERROR = 'PROVIDER_ERROR',
  SIGNATURE_MISMATCH = 'SIGNATURE_MISMATCH',
  INSUFFICIENT_FUNDS = 'INSUFFICIENT_FUNDS',
  PAYMENT_FAILED = 'PAYMENT_FAILED',
}

export class PaymentException extends Error {
  constructor(
    public code: PaymentErrorCode,
    public message: string,
    public provider?: string,
  ) {
    super(message);
  }
}
```

## Security Best Practices

### 1. **Environment Variables**
- Never commit actual API keys to version control
- Use different keys for development and production
- Rotate webhook secrets regularly

### 2. **Webhook Security**
- Always verify webhook signatures
- Use HTTPS endpoints for webhooks
- Implement rate limiting on webhook endpoints

### 3. **API Security**
- Validate all input parameters
- Log all payment transactions
- Implement proper error handling without exposing sensitive data

## Module Integration

### 1. **Import in App Module**

```typescript
// src/app.module.ts
import { PaymentsConfigModule } from './configuration/payments';

@Module({
  imports: [
    // ... other modules
    PaymentsConfigModule,
  ],
})
export class AppModule {}
```

### 2. **Use in Payment Module**

```typescript
// src/modules/payments/payment.module.ts
import { Module } from '@nestjs/common';
import { PaymentsConfigModule } from '@configuration/payments';

@Module({
  imports: [PaymentsConfigModule],
  providers: [PaymentService],
  controllers: [PaymentController],
  exports: [PaymentService],
})
export class PaymentModule {}
```

## Testing

### 1. **Unit Tests**

```typescript
describe('PaymentsConfigService', () => {
  let service: PaymentsConfigService;

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        PaymentsConfigService,
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn().mockImplementation((key: string) => {
              if (key === 'payments.razorpay') {
                return {
                  keyId: 'test_key',
                  keySecret: 'test_secret',
                  webhookSecret: 'test_webhook',
                };
              }
              return null;
            }),
          },
        },
      ],
    }).compile();

    service = module.get<PaymentsConfigService>(PaymentsConfigService);
  });

  it('should return enabled providers', () => {
    expect(service.enabledProviders).toContain('razorpay');
  });
});
```

### 2. **Integration Tests**

```typescript
describe('Payment Integration', () => {
  it('should create payment order', async () => {
    // Test payment order creation
  });

  it('should verify payment signature', async () => {
    // Test payment verification
  });
});
```

This configuration system provides a flexible, secure, and maintainable way to handle multiple payment providers in your NestJS application.
