# Payment Module Troubleshooting & Debugging Guide

## Common Issues and Solutions

### 1. Provider Registration Issues

#### Problem: "Payment provider X is not available"

**Symptoms:**
```
NotValidServerError: Payment provider RAZORPAY is not available or not configured
```

**Root Causes:**
- Provider not registered in Factory
- Provider dependency injection missing
- Provider throws error during initialization

**Solutions:**

1. **Check Factory Registration:**
```typescript
// Verify provider is registered in PaymentProviderFactory
private initializeProviders(): void {
  this.providers.set(PaymentGateway.RAZORPAY, this.razorpayProvider); // ✅ Should be here
  this.providers.set(PaymentGateway.CASHFREE, this.cashfreeProvider);
  this.providers.set(PaymentGateway.DEMO, this.demoProvider);
}
```

2. **Check Module Providers:**
```typescript
// Verify provider is in PaymentsModule
@Module({
  providers: [
    RazorpayProvider, // ✅ Should be here
    CashfreeProvider,
    DemoPaymentProvider,
    PaymentProviderFactory,
    // ...
  ],
})
export class PaymentsModule {}
```

3. **Check Provider Dependencies:**
```typescript
// Verify provider constructor dependencies
@Injectable()
export class RazorpayProvider extends BasePaymentProvider {
  constructor(
    private readonly monitoringService: MonitoringService, // ✅ Must be available
    private readonly configService: PaymentsConfigService, // ✅ Must be available
  ) {
    super();
  }
}
```

**Debugging Commands:**
```bash
# Check available providers
curl http://localhost:3000/payments/providers

# Check provider status
curl http://localhost:3000/payments/providers/razorpay/status
```

### 2. Generic Type Compilation Errors

#### Problem: TypeScript compilation errors with generic types

**Symptoms:**
```
Type 'DemoPaymentResponse' is not assignable to type 'T'
```

**Root Causes:**
- Missing type casting in provider implementations
- Incorrect generic method signatures
- Interface mismatch

**Solutions:**

1. **Add Type Casting:**
```typescript
// ❌ Incorrect
async createPayment<T>(dto: CreatePaymentDto): Promise<T> {
  const response = this.callAPI(dto);
  return response; // Error: can't assign specific type to generic T
}

// ✅ Correct
async createPayment<T>(dto: CreatePaymentDto): Promise<T> {
  const response = this.callAPI(dto);
  return response as T; // Type cast to generic T
}
```

2. **Use Default Generic Types:**
```typescript
// ✅ Provide default type for better inference
async createPayment<T = RazorpayOrderResponse>(dto: CreatePaymentDto): Promise<T> {
  const response = await this.razorpay.orders.create(options);
  return response as T;
}
```

3. **Check Interface Implementation:**
```typescript
// ✅ Ensure all methods are properly implemented
export class RazorpayProvider extends BasePaymentProvider implements IPaymentProvider {
  async createPayment<T = any>(dto: CreatePaymentDto): Promise<T> { /* ... */ }
  async verifyPayment<T = any>(paymentId: string): Promise<T> { /* ... */ }
  async processWebhook<T = any>(webhookData: ProcessWebhookDto): Promise<T> { /* ... */ }
  async refundPayment<T = any>(paymentId: string, amount: number): Promise<T> { /* ... */ }
}
```

### 3. Strategy Pattern Issues

#### Problem: Strategy not finding correct provider

**Symptoms:**
```
Error: Provider not found for gateway: RAZORPAY
Strategy pattern failing to coordinate components
```

**Root Causes:**
- Factory not injected into Strategy
- Handler not processing responses correctly
- Provider throwing unhandled errors

**Solutions:**

1. **Check Strategy Dependencies:**
```typescript
@Injectable()
export class PaymentOperationsStrategy {
  constructor(
    private readonly providerFactory: PaymentProviderFactory, // ✅ Must be injected
    private readonly responseHandler: GatewayResponseHandler, // ✅ Must be injected
  ) {}
}
```

2. **Add Error Handling in Strategy:**
```typescript
async createPayment(dto: CreatePaymentDto): Promise<GatewayPaymentInfo> {
  try {
    // 1. Get provider with error handling
    const provider = this.providerFactory.getProvider(dto.gateway);
    
    // 2. Call provider with timeout
    const gatewayResponse = await Promise.race([
      provider.createPayment(dto),
      this.timeout(30000), // 30 second timeout
    ]);
    
    // 3. Process response with validation
    const paymentInfo = this.responseHandler.extractPaymentInfo(dto.gateway, gatewayResponse);
    
    return paymentInfo;
  } catch (error) {
    this.logger.error('Strategy createPayment failed', {
      gateway: dto.gateway,
      transactionId: dto.transactionId,
      error: error.message,
    });
    throw error;
  }
}

private timeout(ms: number): Promise<never> {
  return new Promise((_, reject) => 
    setTimeout(() => reject(new Error('Operation timeout')), ms)
  );
}
```

### 4. Handler Pattern Issues

#### Problem: Response processing fails

**Symptoms:**
```
Error: Cannot extract payment info from gateway response
Missing required fields in gateway response
Status mapping failed
```

**Root Causes:**
- Gateway response format changed
- Missing status mapping
- Handler not handling all response types

**Solutions:**

1. **Add Response Validation:**
```typescript
private handleRazorpayResponse(response: any): GatewayPaymentInfo {
  // ✅ Validate required fields
  if (!response || !response.id) {
    throw new Error('Invalid Razorpay response: missing payment ID');
  }

  // ✅ Provide fallback values
  return {
    gatewayPaymentId: response.id,
    status: this.mapRazorpayStatus(response.status) || PaymentStatus.PENDING,
    rawResponse: response,
  };
}
```

2. **Comprehensive Status Mapping:**
```typescript
private mapRazorpayStatus(status: string): PaymentStatus {
  const statusMap = {
    'paid': PaymentStatus.SUCCESS,
    'created': PaymentStatus.PENDING,
    'attempted': PaymentStatus.PENDING,
    'failed': PaymentStatus.FAILED,
    'cancelled': PaymentStatus.FAILED,
  };

  const mappedStatus = statusMap[status?.toLowerCase()];
  
  if (!mappedStatus) {
    this.logger.warn(`Unknown Razorpay status: ${status}`);
    return PaymentStatus.PENDING; // Safe fallback
  }

  return mappedStatus;
}
```

3. **Response Schema Validation:**
```typescript
import Joi from 'joi';

private validateRazorpayResponse(response: any): boolean {
  const schema = Joi.object({
    id: Joi.string().required(),
    amount: Joi.number().required(),
    currency: Joi.string().required(),
    status: Joi.string().required(),
    created_at: Joi.number().required(),
  });

  const { error } = schema.validate(response);
  if (error) {
    this.logger.error('Invalid Razorpay response format', { error: error.message });
    return false;
  }

  return true;
}
```

### 5. Webhook Validation Issues

#### Problem: Webhook signature validation failing

**Symptoms:**
```
Error: Invalid webhook signature
Webhook events not being processed
401 Unauthorized responses from webhook endpoints
```

**Root Causes:**
- Incorrect webhook secret configuration
- Wrong signature calculation method
- Raw body not preserved for signature validation

**Solutions:**

1. **Verify Webhook Configuration:**
```typescript
// ✅ Check webhook secrets are properly configured
private validateWebhookConfig() {
  const requiredEnvVars = [
    'RAZORPAY_WEBHOOK_SECRET',
    'CASHFREE_WEBHOOK_SECRET',
  ];

  for (const envVar of requiredEnvVars) {
    if (!process.env[envVar]) {
      throw new Error(`Missing required environment variable: ${envVar}`);
    }
  }
}
```

2. **Preserve Raw Body for Signature Validation:**
```typescript
// In main.ts or webhook middleware
app.use('/webhooks', express.raw({ type: 'application/json' }));

// In webhook controller
@Post('payments/razorpay')
async handleRazorpayWebhook(@Req() req: RawBodyRequest<Request>) {
  const webhookData = {
    payload: JSON.parse(req.rawBody.toString()),
    signature: req.headers['x-razorpay-signature'] as string,
    rawBody: req.rawBody.toString(), // ✅ Preserve raw body
  };

  // Process webhook...
}
```

3. **Debug Signature Validation:**
```typescript
protected validateWebhookSignature(signature: string, payload: any): boolean {
  try {
    const webhookSecret = this.configService.razorpay.webhookSecret;
    const rawBody = JSON.stringify(payload);
    
    const expectedSignature = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');

    // ✅ Add debugging logs
    this.logger.debug('Webhook signature validation', {
      receivedSignature: signature,
      expectedSignature,
      rawBodyLength: rawBody.length,
      secretLength: webhookSecret.length,
    });

    return signature === expectedSignature;
  } catch (error) {
    this.logger.error('Webhook signature validation error', { error: error.message });
    return false;
  }
}
```

### 6. Database and Transaction Issues

#### Problem: Payment data not saving correctly

**Symptoms:**
```
Database constraint violations
Duplicate payment records
Transaction rollback failures
```

**Solutions:**

1. **Add Database Constraints:**
```typescript
// In Payment entity
@Entity('payments')
@Index(['transactionId'], { unique: true })
@Index(['gatewayPaymentId'], { unique: true })
export class Payment {
  @Column({ unique: true })
  transactionId: string;

  @Column({ unique: true, nullable: true })
  gatewayPaymentId: string;
}
```

2. **Handle Duplicate Transactions:**
```typescript
async create(createPaymentDto: CreatePaymentDto): Promise<Payment> {
  try {
    // ✅ Check for existing transaction
    const existingPayment = await this.paymentRepository.findOne({
      where: { transactionId: createPaymentDto.transactionId },
    });

    if (existingPayment) {
      throw new ConflictException(
        `Payment with transaction ID ${createPaymentDto.transactionId} already exists`
      );
    }

    // Create new payment...
  } catch (error) {
    if (error.code === '23505') { // PostgreSQL unique violation
      throw new ConflictException('Duplicate transaction ID');
    }
    throw error;
  }
}
```

3. **Use Database Transactions:**
```typescript
async processWebhook(gateway: PaymentGateway, webhookData: any): Promise<Payment> {
  return this.paymentRepository.manager.transaction(async (transactionalEntityManager) => {
    // Find payment
    const payment = await transactionalEntityManager.findOne(Payment, {
      where: { gatewayPaymentId: webhookData.paymentId },
    });

    if (!payment) {
      throw new NotFoundException('Payment not found');
    }

    // Update payment
    payment.status = this.mapStatus(webhookData.status);
    payment.gatewayResponse = webhookData;

    // Save within transaction
    return transactionalEntityManager.save(payment);
  });
}
```

## Debugging Tools and Techniques

### 1. Logging and Monitoring

```typescript
// Enhanced logging configuration
@Injectable()
export class PaymentLogger {
  private readonly logger = new Logger(PaymentLogger.name);

  logPaymentCreation(dto: CreatePaymentDto, payment: Payment, duration: number) {
    this.logger.log({
      event: 'payment_created',
      transactionId: dto.transactionId,
      gateway: dto.gateway,
      amount: dto.amount,
      paymentId: payment.id,
      gatewayPaymentId: payment.gatewayPaymentId,
      duration_ms: duration,
      timestamp: new Date().toISOString(),
    });
  }

  logPaymentError(context: string, error: Error, metadata?: any) {
    this.logger.error({
      event: 'payment_error',
      context,
      error: error.message,
      stack: error.stack,
      metadata,
      timestamp: new Date().toISOString(),
    });
  }
}
```

### 2. Health Checks

```typescript
// Payment system health checks
@Controller('health')
export class HealthController {
  constructor(private readonly providerFactory: PaymentProviderFactory) {}

  @Get('payments')
  async checkPaymentHealth() {
    const results = {};
    const gateways = [PaymentGateway.RAZORPAY, PaymentGateway.CASHFREE, PaymentGateway.DEMO];

    for (const gateway of gateways) {
      try {
        const provider = this.providerFactory.getProvider(gateway);
        // Simple ping test
        const isHealthy = await this.pingProvider(provider, gateway);
        results[gateway] = { status: isHealthy ? 'healthy' : 'unhealthy' };
      } catch (error) {
        results[gateway] = { status: 'error', error: error.message };
      }
    }

    return results;
  }

  private async pingProvider(provider: any, gateway: PaymentGateway): Promise<boolean> {
    try {
      if (gateway === PaymentGateway.DEMO) {
        return true; // Demo is always healthy
      }

      // Add provider-specific health checks
      return await provider.healthCheck?.() || true;
    } catch {
      return false;
    }
  }
}
```

### 3. Testing Utilities

```typescript
// Payment testing utilities
export class PaymentTestUtils {
  static createTestPaymentDto(overrides: Partial<CreatePaymentDto> = {}): CreatePaymentDto {
    return {
      transactionId: `test_${Date.now()}`,
      userId: 'test_user',
      amount: 1000,
      currency: 'INR',
      gateway: PaymentGateway.DEMO,
      description: 'Test payment',
      ...overrides,
    };
  }

  static async createTestPayment(
    paymentsService: PaymentsService,
    overrides: Partial<CreatePaymentDto> = {},
  ): Promise<Payment> {
    const dto = this.createTestPaymentDto(overrides);
    return paymentsService.create(dto);
  }

  static simulateWebhookData(gateway: PaymentGateway, paymentId: string, status: string) {
    switch (gateway) {
      case PaymentGateway.RAZORPAY:
        return {
          event: 'payment.captured',
          payload: {
            payment: {
              entity: {
                id: paymentId,
                status,
                amount: 100000,
                currency: 'INR',
              },
            },
          },
        };
      
      case PaymentGateway.DEMO:
        return {
          event: 'payment.success',
          payment_id: paymentId,
          status,
        };
      
      default:
        throw new Error(`No webhook simulation for ${gateway}`);
    }
  }
}
```

### 4. Performance Monitoring

```typescript
// Performance monitoring decorators
export function MonitorPerformance(operation: string) {
  return function (target: any, propertyName: string, descriptor: PropertyDescriptor) {
    const method = descriptor.value;

    descriptor.value = async function (...args: any[]) {
      const start = Date.now();
      
      try {
        const result = await method.apply(this, args);
        const duration = Date.now() - start;
        
        // Log successful operation
        this.logger?.log(`${operation} completed in ${duration}ms`);
        
        // Send metrics to monitoring system
        this.monitoringService?.histogram('payment_operation_duration', duration, {
          operation,
          status: 'success',
        });

        return result;
      } catch (error) {
        const duration = Date.now() - start;
        
        // Log failed operation
        this.logger?.error(`${operation} failed after ${duration}ms: ${error.message}`);
        
        // Send error metrics
        this.monitoringService?.histogram('payment_operation_duration', duration, {
          operation,
          status: 'error',
        });

        throw error;
      }
    };
  };
}

// Usage
export class PaymentsService {
  @MonitorPerformance('payment_creation')
  async create(dto: CreatePaymentDto): Promise<Payment> {
    // Implementation...
  }
}
```

## Debugging Commands

### 1. Development Debugging

```bash
# Check payment module status
curl http://localhost:3000/health/payments

# List available providers
curl http://localhost:3000/payments/providers

# Check demo provider statistics
curl http://localhost:3000/payments/demo/stats

# Set demo success rate for testing
curl -X POST http://localhost:3000/payments/demo/success-rate/1.0

# Clear demo database
curl -X DELETE http://localhost:3000/payments/demo/database

# Create test payment
curl -X POST http://localhost:3000/payments \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "debug-test-'$(date +%s)'",
    "userId": "debug-user",
    "amount": 1000,
    "gateway": "DEMO",
    "currency": "INR",
    "description": "Debug test payment"
  }'
```

### 2. Database Debugging

```sql
-- Check payment records
SELECT 
  id, 
  transaction_id, 
  gateway_payment_id, 
  gateway, 
  status, 
  amount, 
  created_at
FROM payments 
ORDER BY created_at DESC 
LIMIT 10;

-- Check for duplicate transactions
SELECT 
  transaction_id, 
  COUNT(*) as count
FROM payments 
GROUP BY transaction_id 
HAVING COUNT(*) > 1;

-- Check payment status distribution
SELECT 
  gateway, 
  status, 
  COUNT(*) as count,
  AVG(amount) as avg_amount
FROM payments 
GROUP BY gateway, status;
```

### 3. Log Analysis

```bash
# Filter payment-related logs
tail -f application.log | grep -i payment

# Monitor error logs
tail -f error.log | grep -E "(PaymentError|Failed to)"

# Check webhook processing
tail -f application.log | grep -i webhook

# Monitor performance
tail -f application.log | grep -E "duration|performance"
```

## Best Practices for Debugging

### 1. Structured Logging

```typescript
// Use structured logging for better searchability
this.logger.log({
  event: 'payment_processing',
  transactionId: dto.transactionId,
  gateway: dto.gateway,
  amount: dto.amount,
  userId: dto.userId,
  timestamp: new Date().toISOString(),
  correlationId: context.correlationId,
});
```

### 2. Error Context

```typescript
// Provide rich error context
try {
  const result = await provider.createPayment(dto);
  return result;
} catch (error) {
  throw new PaymentError(
    `Failed to create payment: ${error.message}`,
    'PAYMENT_CREATION_FAILED',
    dto.gateway,
    dto.transactionId,
    {
      originalError: error,
      paymentData: dto,
      providerResponse: error.response?.data,
      timestamp: new Date().toISOString(),
    }
  );
}
```

### 3. Correlation IDs

```typescript
// Use correlation IDs to trace requests across services
@Injectable()
export class CorrelationMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    const correlationId = req.headers['x-correlation-id'] || uuidv4();
    req['correlationId'] = correlationId;
    res.setHeader('X-Correlation-ID', correlationId);
    next();
  }
}
```

This troubleshooting guide provides comprehensive solutions for common issues in the payment module architecture, along with debugging tools and best practices for maintaining system reliability.
