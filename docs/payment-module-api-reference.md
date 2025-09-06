# Payment Module API Reference

## Overview

This document provides a comprehensive API reference for the Payment Module, including all interfaces, classes, methods, and their usage patterns.

## Core Interfaces

### IPaymentProvider

The main interface that all payment providers must implement.

```typescript
interface IPaymentProvider {
  createPayment<T = any>(createPaymentDto: CreatePaymentDto): Promise<T>;
  verifyPayment<T = any>(paymentId: string): Promise<T>;
  processWebhook<T = any>(webhookData: ProcessWebhookDto): Promise<T>;
  refundPayment<T = any>(paymentId: string, amount: number, reason?: string): Promise<T>;
}
```

**Generic Type Parameters:**
- `T`: The return type for the specific provider response

**Methods:**

#### `createPayment<T>(createPaymentDto: CreatePaymentDto): Promise<T>`
Creates a new payment order with the payment gateway.

**Parameters:**
- `createPaymentDto`: Payment creation data
- **Returns:** Gateway-specific payment response

**Example:**
```typescript
const response = await provider.createPayment<RazorpayOrderResponse>({
  transactionId: 'txn_123',
  userId: 'user_456',
  amount: 1000,
  currency: 'INR',
  gateway: PaymentGateway.RAZORPAY,
});
```

#### `verifyPayment<T>(paymentId: string): Promise<T>`
Verifies the status of a payment with the gateway.

**Parameters:**
- `paymentId`: Gateway payment identifier
- **Returns:** Gateway-specific verification response

#### `processWebhook<T>(webhookData: ProcessWebhookDto): Promise<T>`
Processes webhook notifications from the payment gateway.

**Parameters:**
- `webhookData`: Webhook payload and metadata
- **Returns:** Processed webhook data

#### `refundPayment<T>(paymentId: string, amount: number, reason?: string): Promise<T>`
Initiates a refund for a successful payment.

**Parameters:**
- `paymentId`: Gateway payment identifier
- `amount`: Refund amount
- `reason`: Optional refund reason
- **Returns:** Gateway-specific refund response

---

### GatewayPaymentInfo

Standardized payment information extracted from gateway responses.

```typescript
interface GatewayPaymentInfo {
  gatewayPaymentId: string;
  status: PaymentStatus;
  rawResponse: any;
}
```

**Properties:**
- `gatewayPaymentId`: Unique payment identifier from the gateway
- `status`: Normalized payment status
- `rawResponse`: Original gateway response for debugging

---

### GatewayWebhookInfo

Standardized webhook information extracted from gateway webhooks.

```typescript
interface GatewayWebhookInfo {
  gatewayPaymentId: string;
  status: PaymentStatus;
  event: string;
  rawResponse: any;
}
```

**Properties:**
- `gatewayPaymentId`: Payment identifier from webhook
- `status`: Updated payment status
- `event`: Webhook event type
- `rawResponse`: Original webhook payload

## Data Transfer Objects (DTOs)

### CreatePaymentDto

```typescript
class CreatePaymentDto {
  @IsString()
  @IsNotEmpty()
  transactionId: string;

  @IsString()
  @IsNotEmpty()
  userId: string;

  @IsNumber()
  @IsPositive()
  amount: number;

  @IsString()
  @IsOptional()
  currency?: string = 'INR';

  @IsEnum(PaymentGateway)
  gateway: PaymentGateway;

  @IsString()
  @IsOptional()
  description?: string;

  @IsString()
  @IsOptional()
  receipt?: string;

  @IsUrl()
  @IsOptional()
  callbackUrl?: string;

  @IsUrl()
  @IsOptional()
  webhookUrl?: string;
}
```

**Validation Rules:**
- `transactionId`: Required, unique identifier for the transaction
- `userId`: Required, user identifier
- `amount`: Required, positive number (in smallest currency unit)
- `currency`: Optional, defaults to 'INR'
- `gateway`: Required, must be valid PaymentGateway enum value
- `description`: Optional, payment description
- `receipt`: Optional, receipt identifier
- `callbackUrl`: Optional, user redirect URL after payment
- `webhookUrl`: Optional, webhook notification URL

**Example:**
```typescript
const createPaymentDto: CreatePaymentDto = {
  transactionId: 'order_123_payment',
  userId: 'user_456',
  amount: 50000, // ₹500.00 in paise
  currency: 'INR',
  gateway: PaymentGateway.RAZORPAY,
  description: 'Order #123 payment',
  callbackUrl: 'https://myapp.com/payment/callback',
  webhookUrl: 'https://myapp.com/webhooks/payment',
};
```

---

### ProcessWebhookDto

```typescript
class ProcessWebhookDto {
  @IsObject()
  payload: any;

  @IsString()
  @IsNotEmpty()
  signature: string;

  @IsString()
  @IsNotEmpty()
  rawBody: string;
}
```

**Properties:**
- `payload`: Parsed webhook payload
- `signature`: Webhook signature for validation
- `rawBody`: Raw request body for signature verification

---

### RefundDto

```typescript
class RefundDto {
  @IsString()
  @IsNotEmpty()
  paymentId: string;

  @IsNumber()
  @IsPositive()
  amount: number;

  @IsString()
  @IsOptional()
  reason?: string;
}
```

## Core Classes

### PaymentProviderFactory

Manages payment provider registration and retrieval.

```typescript
@Injectable()
export class PaymentProviderFactory {
  constructor(
    private readonly razorpayProvider: RazorpayProvider,
    private readonly cashfreeProvider: CashfreeProvider,
    private readonly demoProvider: DemoPaymentProvider,
  ) {}

  getProvider(gateway: PaymentGateway): IPaymentProvider;
  getAvailableProviders(): PaymentGateway[];
  isProviderAvailable(gateway: PaymentGateway): boolean;
}
```

#### Methods

##### `getProvider(gateway: PaymentGateway): IPaymentProvider`
Retrieves a provider instance for the specified gateway.

**Parameters:**
- `gateway`: Payment gateway enum value

**Returns:** Provider instance implementing IPaymentProvider

**Throws:** `NotValidServerError` if provider not available

**Example:**
```typescript
const provider = factory.getProvider(PaymentGateway.RAZORPAY);
const payment = await provider.createPayment(dto);
```

##### `getAvailableProviders(): PaymentGateway[]`
Returns list of available payment gateways.

**Returns:** Array of available PaymentGateway enum values

##### `isProviderAvailable(gateway: PaymentGateway): boolean`
Checks if a specific provider is available.

**Parameters:**
- `gateway`: Payment gateway to check

**Returns:** Boolean indicating availability

---

### PaymentOperationsStrategy

Coordinates payment operations across providers and handlers.

```typescript
@Injectable()
export class PaymentOperationsStrategy {
  constructor(
    private readonly providerFactory: PaymentProviderFactory,
    private readonly responseHandler: GatewayResponseHandler,
  ) {}

  async createPayment(createPaymentDto: CreatePaymentDto): Promise<GatewayPaymentInfo>;
  async processWebhook(gateway: PaymentGateway, webhookData: any): Promise<GatewayWebhookInfo>;
  async processRefund(gateway: PaymentGateway, paymentId: string, amount: number, reason?: string): Promise<any>;
  async verifyPayment(gateway: PaymentGateway, paymentId: string): Promise<any>;
}
```

#### Methods

##### `createPayment(createPaymentDto: CreatePaymentDto): Promise<GatewayPaymentInfo>`
Creates a payment using the strategy pattern.

**Process Flow:**
1. Get provider from factory
2. Call provider's createPayment method
3. Process response through handler
4. Return standardized payment info

**Example:**
```typescript
const paymentInfo = await strategy.createPayment({
  transactionId: 'txn_123',
  userId: 'user_456',
  amount: 1000,
  gateway: PaymentGateway.RAZORPAY,
  currency: 'INR',
});

console.log(paymentInfo.gatewayPaymentId); // razorpay payment id
console.log(paymentInfo.status); // PaymentStatus enum
```

##### `processWebhook(gateway: PaymentGateway, webhookData: any): Promise<GatewayWebhookInfo>`
Processes webhook notifications.

**Process Flow:**
1. Get provider from factory
2. Validate webhook signature
3. Process webhook data
4. Extract standardized webhook info

##### `processRefund(gateway: PaymentGateway, paymentId: string, amount: number, reason?: string): Promise<any>`
Processes payment refunds.

**Parameters:**
- `gateway`: Payment gateway
- `paymentId`: Gateway payment identifier
- `amount`: Refund amount
- `reason`: Optional refund reason

##### `verifyPayment(gateway: PaymentGateway, paymentId: string): Promise<any>`
Verifies payment status with gateway.

---

### GatewayResponseHandler

Processes and normalizes gateway-specific responses.

```typescript
@Injectable()
export class GatewayResponseHandler {
  extractPaymentInfo(gateway: PaymentGateway, gatewayResponse: any): GatewayPaymentInfo;
  extractWebhookInfo(gateway: PaymentGateway, webhookData: any): GatewayWebhookInfo;
  private handleRazorpayResponse(response: any): GatewayPaymentInfo;
  private handleCashfreeResponse(response: any): GatewayPaymentInfo;
  private handleDemoResponse(response: any): GatewayPaymentInfo;
}
```

#### Methods

##### `extractPaymentInfo(gateway: PaymentGateway, gatewayResponse: any): GatewayPaymentInfo`
Extracts standardized payment information from gateway responses.

**Response Mapping:**

**Razorpay:**
```typescript
// Input
{
  id: "pay_xxx",
  order_id: "order_xxx",
  amount: 100000,
  currency: "INR",
  status: "captured"
}

// Output
{
  gatewayPaymentId: "pay_xxx",
  status: PaymentStatus.SUCCESS,
  rawResponse: { /* original response */ }
}
```

**Cashfree:**
```typescript
// Input
{
  order_id: "order_xxx",
  payment_id: "pay_xxx",
  order_status: "PAID",
  order_amount: 1000.00
}

// Output
{
  gatewayPaymentId: "pay_xxx",
  status: PaymentStatus.SUCCESS,
  rawResponse: { /* original response */ }
}
```

**Demo:**
```typescript
// Input
{
  paymentId: "demo_pay_xxx",
  success: true,
  status: "SUCCESS"
}

// Output
{
  gatewayPaymentId: "demo_pay_xxx",
  status: PaymentStatus.SUCCESS,
  rawResponse: { /* original response */ }
}
```

---

### PaymentsService

Main service for payment business logic.

```typescript
@Injectable()
export class PaymentsService {
  constructor(
    @InjectRepository(Payment) private readonly paymentRepository: Repository<Payment>,
    private readonly cacheService: CacheService,
    private readonly monitoringService: MonitoringService,
    private readonly providerFactory: PaymentProviderFactory,
    private readonly operationsStrategy: PaymentOperationsStrategy,
  ) {}

  async create(createPaymentDto: CreatePaymentDto): Promise<Payment>;
  async processWebhook(gateway: PaymentGateway, webhookData: any): Promise<Payment>;
  async findById(id: string): Promise<Payment>;
  async findByTransactionId(transactionId: string): Promise<Payment>;
  async verifyPayment(gateway: PaymentGateway, gatewayPaymentId: string): Promise<any>;
  async refund(refundDto: RefundDto): Promise<Payment>;
  async findAll(queryDto: PaymentQueryDto): Promise<PaginatedResponseDto<Payment>>;
}
```

#### Methods

##### `create(createPaymentDto: CreatePaymentDto): Promise<Payment>`
Creates a new payment.

**Process:**
1. Validate provider availability
2. Create payment through strategy
3. Save to database
4. Return saved payment entity

**Example:**
```typescript
const payment = await paymentsService.create({
  transactionId: 'order_123',
  userId: 'user_456',
  amount: 50000,
  currency: 'INR',
  gateway: PaymentGateway.RAZORPAY,
  description: 'Order payment',
});

console.log(payment.id); // Database ID
console.log(payment.gatewayPaymentId); // Gateway payment ID
console.log(payment.status); // Payment status
```

##### `processWebhook(gateway: PaymentGateway, webhookData: any): Promise<Payment>`
Processes webhook and updates payment status.

**Process:**
1. Process webhook through strategy
2. Find payment by gateway payment ID
3. Update payment status
4. Save updated payment

##### `findById(id: string): Promise<Payment>`
Finds payment by database ID.

##### `findByTransactionId(transactionId: string): Promise<Payment>`
Finds payment by transaction ID.

##### `verifyPayment(gateway: PaymentGateway, gatewayPaymentId: string): Promise<any>`
Verifies payment with gateway and returns verification result.

##### `refund(refundDto: RefundDto): Promise<Payment>`
Processes payment refund.

**Example:**
```typescript
const refundedPayment = await paymentsService.refund({
  paymentId: 'payment_123',
  amount: 25000, // Partial refund ₹250
  reason: 'Customer requested refund',
});
```

##### `findAll(queryDto: PaymentQueryDto): Promise<PaginatedResponseDto<Payment>>`
Retrieves paginated list of payments with filters.

## Provider Implementations

### RazorpayProvider

```typescript
@Injectable()
export class RazorpayProvider extends BasePaymentProvider {
  constructor(
    private readonly monitoringService: MonitoringService,
    private readonly configService: PaymentsConfigService,
  ) {
    super();
    this.razorpay = new Razorpay({
      key_id: this.configService.razorpay.keyId,
      key_secret: this.configService.razorpay.keySecret,
    });
  }

  async createPayment<T = RazorpayOrder>(createPaymentDto: CreatePaymentDto): Promise<T>;
  async verifyPayment<T = RazorpayPayment>(paymentId: string): Promise<T>;
  async processWebhook<T = any>(webhookData: ProcessWebhookDto): Promise<T>;
  async refundPayment<T = RazorpayRefund>(paymentId: string, amount: number): Promise<T>;
}
```

#### Response Types

**RazorpayOrder:**
```typescript
interface RazorpayOrder {
  id: string;
  entity: string;
  amount: number;
  amount_paid: number;
  amount_due: number;
  currency: string;
  receipt: string;
  offer_id: string;
  status: string;
  attempts: number;
  notes: Record<string, string>;
  created_at: number;
}
```

**RazorpayPayment:**
```typescript
interface RazorpayPayment {
  id: string;
  entity: string;
  amount: number;
  currency: string;
  status: string;
  order_id: string;
  invoice_id: string;
  international: boolean;
  method: string;
  amount_refunded: number;
  refund_status: string;
  captured: boolean;
  description: string;
  card_id: string;
  bank: string;
  wallet: string;
  vpa: string;
  email: string;
  contact: string;
  notes: Record<string, string>;
  fee: number;
  tax: number;
  error_code: string;
  error_description: string;
  created_at: number;
}
```

---

### CashfreeProvider

```typescript
@Injectable()
export class CashfreeProvider extends BasePaymentProvider {
  constructor(
    private readonly monitoringService: MonitoringService,
    private readonly configService: PaymentsConfigService,
  ) {
    super();
  }

  async createPayment<T = CashfreeOrder>(createPaymentDto: CreatePaymentDto): Promise<T>;
  async verifyPayment<T = CashfreePayment>(paymentId: string): Promise<T>;
  async processWebhook<T = any>(webhookData: ProcessWebhookDto): Promise<T>;
  async refundPayment<T = CashfreeRefund>(paymentId: string, amount: number, reason?: string): Promise<T>;
}
```

#### Response Types

**CashfreeOrder:**
```typescript
interface CashfreeOrder {
  order_id: string;
  order_amount: number;
  order_currency: string;
  order_status: string;
  order_token: string;
  payment_link: string;
}
```

---

### DemoPaymentProvider

```typescript
@Injectable()
export class DemoPaymentProvider extends BasePaymentProvider {
  private readonly successRate: number = 0.9;
  private readonly demoDatabase = new Map();

  async createPayment<T = DemoPaymentResponse>(createPaymentDto: CreatePaymentDto): Promise<T>;
  async verifyPayment<T = DemoVerificationResponse>(paymentId: string): Promise<T>;
  async processWebhook<T = any>(webhookData: ProcessWebhookDto): Promise<T>;
  async refundPayment<T = DemoRefundResponse>(paymentId: string, amount: number): Promise<T>;

  // Demo-specific methods
  getStats(): DemoStats;
  clearDatabase(): void;
  setSuccessRate(rate: number): void;
}
```

#### Demo Response Types

**DemoPaymentResponse:**
```typescript
interface DemoPaymentResponse {
  success: boolean;
  paymentId: string;
  orderId: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  gatewayResponse: {
    gateway: string;
    merchant_id: string;
    transaction_id: string;
    payment_method: string;
    created_at: string;
  };
  error?: string;
}
```

**DemoStats:**
```typescript
interface DemoStats {
  total: number;
  successful: number;
  failed: number;
  totalAmount: number;
  successRate: number;
}
```

## Enums

### PaymentGateway

```typescript
export enum PaymentGateway {
  RAZORPAY = 'RAZORPAY',
  CASHFREE = 'CASHFREE',
  DEMO = 'DEMO',
}
```

### PaymentStatus

```typescript
export enum PaymentStatus {
  PENDING = 'PENDING',
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
  CANCELLED = 'CANCELLED',
  REFUNDED = 'REFUNDED',
  PARTIAL_REFUNDED = 'PARTIAL_REFUNDED',
}
```

## Error Classes

### PaymentError

```typescript
export class PaymentError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly gateway?: PaymentGateway,
    public readonly transactionId?: string,
    public readonly metadata?: any,
  ) {
    super(message);
    this.name = 'PaymentError';
  }
}
```

### NotValidServerError

```typescript
export class NotValidServerError extends Error {
  constructor(options: {
    context: string;
    code: string;
    public: { message: string };
    metadata?: any;
  }) {
    super(options.public.message);
    this.name = 'NotValidServerError';
  }
}
```

## Configuration Interfaces

### PaymentsConfig

```typescript
interface PaymentsConfig {
  razorpay: {
    keyId: string;
    keySecret: string;
    webhookSecret: string;
    baseUrl: string;
  };
  cashfree: {
    appId: string;
    secretKey: string;
    webhookSecret: string;
    baseUrl: string;
  };
  demo: {
    enabled: boolean;
    successRate: number;
  };
}
```

## Usage Examples

### Complete Payment Flow

```typescript
// 1. Create payment
const payment = await paymentsService.create({
  transactionId: 'order_123',
  userId: 'user_456',
  amount: 50000,
  currency: 'INR',
  gateway: PaymentGateway.RAZORPAY,
  description: 'Order #123',
  callbackUrl: 'https://myapp.com/callback',
  webhookUrl: 'https://myapp.com/webhook',
});

// 2. Handle webhook (in webhook controller)
const updatedPayment = await paymentsService.processWebhook(
  PaymentGateway.RAZORPAY,
  {
    payload: webhookPayload,
    signature: webhookSignature,
    rawBody: rawRequestBody,
  }
);

// 3. Verify payment (optional)
const verification = await paymentsService.verifyPayment(
  PaymentGateway.RAZORPAY,
  payment.gatewayPaymentId,
);

// 4. Process refund (if needed)
const refundedPayment = await paymentsService.refund({
  paymentId: payment.id,
  amount: 25000,
  reason: 'Customer request',
});
```

This API reference provides comprehensive documentation for all public interfaces, classes, and methods in the payment module architecture.
