# Payment Module Architecture Documentation

## Overview

The Payment Module is built using a sophisticated multi-layered architecture that implements several design patterns to ensure scalability, maintainability, and type safety. This document explains how everything works behind the scenes.

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                    Payment Module Architecture                   │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  ┌─────────────────┐    ┌──────────────────────────────────────┐ │
│  │  Controller     │    │           Service Layer              │ │
│  │                 │────┤                                      │ │
│  │ PaymentsCtrl    │    │        PaymentsService               │ │
│  └─────────────────┘    └──────────────────────────────────────┘ │
│           │                              │                      │
│           │                              ▼                      │
│           │              ┌──────────────────────────────────────┐ │
│           │              │         Strategy Pattern             │ │
│           │              │                                      │ │
│           │              │    PaymentOperationsStrategy         │ │
│           │              └──────────────────────────────────────┘ │
│           │                              │                      │
│           │                              ▼                      │
│           │              ┌──────────────────────────────────────┐ │
│           │              │         Factory Pattern              │ │
│           │              │                                      │ │
│           │              │     PaymentProviderFactory           │ │
│           │              └──────────────────────────────────────┘ │
│           │                              │                      │
│           │                              ▼                      │
│           │              ┌──────────────────────────────────────┐ │
│           │              │            Providers                 │ │
│           │              │                                      │ │
│           │              │  ┌─────────┐ ┌─────────┐ ┌─────────┐ │ │
│           │              │  │Razorpay │ │Cashfree │ │  Demo   │ │ │
│           │              │  │Provider │ │Provider │ │Provider │ │ │
│           │              │  └─────────┘ └─────────┘ └─────────┘ │ │
│           │              └──────────────────────────────────────┘ │
│           │                              │                      │
│           │                              ▼                      │
│           │              ┌──────────────────────────────────────┐ │
│           │              │         Handler Pattern              │ │
│           │              │                                      │ │
│           │              │     GatewayResponseHandler           │ │
│           └──────────────┤                                      │ │
│                          └──────────────────────────────────────┘ │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

## Design Patterns Implementation

### 1. Factory Pattern - Provider Management

**Purpose**: Centrally manages payment provider registration and retrieval

**Location**: `src/modules/payments/factories/payment-provider.factory.ts`

**How it works**:
```typescript
@Injectable()
export class PaymentProviderFactory {
  private providers = new Map<PaymentGateway, IPaymentProvider>();

  constructor(
    private readonly razorpayProvider: RazorpayProvider,
    private readonly cashfreeProvider: CashfreeProvider,
    private readonly demoProvider: DemoPaymentProvider,
  ) {
    this.initializeProviders();
  }

  private initializeProviders(): void {
    // Register providers in a centralized way
    this.providers.set(PaymentGateway.RAZORPAY, this.razorpayProvider);
    this.providers.set(PaymentGateway.CASHFREE, this.cashfreeProvider);
    this.providers.set(PaymentGateway.DEMO, this.demoProvider);
  }

  getProvider(gateway: PaymentGateway): IPaymentProvider {
    const provider = this.providers.get(gateway);
    if (!provider) {
      throw new NotValidServerError({
        context: 'PaymentProviderFactory.getProvider',
        code: ErrorCodes.INVALID_PAYMENT_GATEWAY,
        public: { message: `Payment provider ${gateway} is not available` },
      });
    }
    return provider;
  }
}
```

**Benefits**:
- **Single Responsibility**: Only responsible for provider management
- **Open/Closed Principle**: Easy to add new providers without modifying existing code
- **Error Handling**: Centralized provider availability checking
- **Dependency Injection**: All providers are injected and managed by NestJS

### 2. Strategy Pattern - Operation Coordination

**Purpose**: Provides unified interface for different payment operations

**Location**: `src/modules/payments/strategies/payment-operations.strategy.ts`

**How it works**:
```typescript
@Injectable()
export class PaymentOperationsStrategy {
  constructor(
    private readonly providerFactory: PaymentProviderFactory,
    private readonly responseHandler: GatewayResponseHandler,
  ) {}

  async createPayment(createPaymentDto: CreatePaymentDto): Promise<GatewayPaymentInfo> {
    // 1. Get the appropriate provider using Factory
    const provider = this.providerFactory.getProvider(createPaymentDto.gateway);
    
    // 2. Call provider's createPayment method
    const gatewayResponse = await provider.createPayment(createPaymentDto);
    
    // 3. Process response using Handler pattern
    const paymentInfo = this.responseHandler.extractPaymentInfo(
      createPaymentDto.gateway,
      gatewayResponse,
    );
    
    return paymentInfo;
  }
}
```

**Benefits**:
- **Coordination Layer**: Orchestrates Factory and Handler patterns
- **Consistent Interface**: Same method signature regardless of payment gateway
- **Error Propagation**: Handles errors from both Factory and Handler layers
- **Business Logic Isolation**: Separates operation logic from provider-specific details

### 3. Handler Pattern - Response Processing

**Purpose**: Transforms gateway-specific responses into standardized formats

**Location**: `src/modules/payments/handlers/gateway-response.handler.ts`

**How it works**:
```typescript
@Injectable()
export class GatewayResponseHandler {
  extractPaymentInfo(gateway: PaymentGateway, gatewayResponse: any): GatewayPaymentInfo {
    switch (gateway) {
      case PaymentGateway.RAZORPAY:
        return this.handleRazorpayResponse(gatewayResponse);
      
      case PaymentGateway.CASHFREE:
        return this.handleCashfreeResponse(gatewayResponse);
      
      case PaymentGateway.DEMO:
        return this.handleDemoResponse(gatewayResponse);
      
      default:
        throw new Error(`Unsupported gateway: ${gateway}`);
    }
  }

  private handleRazorpayResponse(response: any): GatewayPaymentInfo {
    return {
      gatewayPaymentId: response.id,
      status: this.mapRazorpayStatus(response.status),
      rawResponse: response,
    };
  }
}
```

**Benefits**:
- **Response Normalization**: Converts different gateway formats to unified structure
- **Status Mapping**: Maps gateway-specific statuses to internal enums
- **Type Safety**: Ensures consistent return types across all gateways
- **Extensibility**: Easy to add new response processing logic

### 4. Service Layer - Business Logic Orchestration

**Purpose**: Coordinates all patterns to implement business requirements

**Location**: `src/modules/payments/services/payments.service.ts`

**How it works**:
```typescript
@Injectable()
export class PaymentsService {
  constructor(
    @InjectRepository(Payment) 
    private readonly paymentRepository: Repository<Payment>,
    private readonly operationsStrategy: PaymentOperationsStrategy,
    private readonly providerFactory: PaymentProviderFactory,
  ) {}

  async create(createPaymentDto: CreatePaymentDto): Promise<Payment> {
    try {
      // 1. Validate provider availability
      if (!this.providerFactory.isProviderAvailable(createPaymentDto.gateway)) {
        throw new NotValidServerError({
          context: 'PaymentsService.create',
          code: ErrorCodes.INVALID_PAYMENT_GATEWAY,
          public: { message: `Payment gateway ${createPaymentDto.gateway} is not available` },
        });
      }

      // 2. Create payment through strategy
      const paymentInfo = await this.operationsStrategy.createPayment(createPaymentDto);

      // 3. Save to database
      const payment = this.paymentRepository.create({
        ...createPaymentDto,
        gatewayPaymentId: paymentInfo.gatewayPaymentId,
        status: paymentInfo.status,
        gatewayResponse: paymentInfo.rawResponse,
      });

      return await this.paymentRepository.save(payment);
    } catch (error) {
      this.monitoringService.error('Failed to create payment', {
        context: 'PaymentsService.create',
        error: error.message,
        data: { transactionId: createPaymentDto.transactionId },
      });
      throw error;
    }
  }
}
```

**Benefits**:
- **Business Logic Coordination**: Manages the complete payment workflow
- **Database Integration**: Handles persistence and retrieval
- **Error Handling**: Comprehensive error logging and monitoring
- **Transaction Management**: Ensures data consistency

## Generic Interface Implementation

### Type Safety with Flexibility

All providers implement a generic interface that provides type safety while maintaining flexibility:

```typescript
interface IPaymentProvider {
  createPayment<T = any>(createPaymentDto: CreatePaymentDto): Promise<T>;
  verifyPayment<T = any>(paymentId: string): Promise<T>;
  processWebhook<T = any>(webhookData: ProcessWebhookDto): Promise<T>;
  refundPayment<T = any>(paymentId: string, amount: number): Promise<T>;
}
```

**How it works**:
1. **Generic Methods**: Each method can return different types based on the provider
2. **Default Fallback**: `T = any` provides flexibility when type isn't specified
3. **Type Casting**: Providers cast their specific response types to `T`
4. **Compile-time Safety**: TypeScript ensures interface compliance

**Example Implementation**:
```typescript
export class DemoPaymentProvider extends BasePaymentProvider {
  async createPayment<T = DemoPaymentResponse>(createPaymentDto: CreatePaymentDto): Promise<T> {
    // ... implementation logic
    
    const response: DemoPaymentResponse = {
      success: isSuccess,
      paymentId,
      orderId,
      amount,
      currency,
      status,
      gatewayResponse: { /* ... */ },
    };

    return response as T; // Type casting for flexibility
  }
}
```

## Data Flow Walkthrough

### Payment Creation Flow

```
1. Controller receives request
   ↓
2. PaymentsService.create() is called
   ↓
3. Service validates provider availability using Factory
   ↓
4. Service calls PaymentOperationsStrategy.createPayment()
   ↓
5. Strategy gets provider from Factory
   ↓
6. Strategy calls provider.createPayment()
   ↓
7. Provider makes API call to external gateway
   ↓
8. Provider returns gateway-specific response
   ↓
9. Strategy passes response to GatewayResponseHandler
   ↓
10. Handler normalizes response to GatewayPaymentInfo
    ↓
11. Strategy returns normalized info to Service
    ↓
12. Service saves payment to database
    ↓
13. Service returns saved Payment entity
    ↓
14. Controller returns response to client
```

### Webhook Processing Flow

```
1. External gateway sends webhook to /webhooks endpoint
   ↓
2. WebhookController receives and validates request
   ↓
3. Controller calls PaymentsService.processWebhook()
   ↓
4. Service calls PaymentOperationsStrategy.processWebhook()
   ↓
5. Strategy gets provider from Factory
   ↓
6. Strategy calls provider.processWebhook()
   ↓
7. Provider validates webhook signature
   ↓
8. Provider returns webhook processing result
   ↓
9. Strategy passes result to GatewayResponseHandler
   ↓
10. Handler extracts webhook info
    ↓
11. Service finds payment by gatewayPaymentId
    ↓
12. Service updates payment status
    ↓
13. Service saves updated payment
    ↓
14. Service returns success response
```

## Error Handling Strategy

### Multi-Layer Error Handling

1. **Provider Level**: Catches gateway API errors
2. **Strategy Level**: Handles provider selection and coordination errors
3. **Service Level**: Manages business logic errors and database issues
4. **Controller Level**: Transforms errors to appropriate HTTP responses

### Error Flow Example

```typescript
// Provider Level
async createPayment<T>(dto: CreatePaymentDto): Promise<T> {
  try {
    const response = await this.gatewayAPI.createOrder(options);
    return response as T;
  } catch (error) {
    this.monitoringService.error('Gateway API error', { error });
    throw error; // Propagate to Strategy
  }
}

// Strategy Level
async createPayment(dto: CreatePaymentDto): Promise<GatewayPaymentInfo> {
  try {
    const provider = this.providerFactory.getProvider(dto.gateway);
    const response = await provider.createPayment(dto);
    return this.responseHandler.extractPaymentInfo(dto.gateway, response);
  } catch (error) {
    this.monitoringService.error('Strategy error', { error });
    throw error; // Propagate to Service
  }
}

// Service Level
async create(dto: CreatePaymentDto): Promise<Payment> {
  try {
    const paymentInfo = await this.operationsStrategy.createPayment(dto);
    return await this.paymentRepository.save(payment);
  } catch (error) {
    this.monitoringService.error('Service error', { error });
    throw new PaymentCreationError(error.message);
  }
}
```

## Testing Architecture

### Comprehensive Testing Strategy

1. **Unit Tests**: Each component tested in isolation
2. **Integration Tests**: Test pattern interactions
3. **E2E Tests**: Full payment flow testing
4. **Demo Provider**: Real-world simulation for development

### Demo Provider Benefits

The Demo Provider serves multiple purposes:

- **Development Testing**: No external API dependencies
- **Integration Testing**: Realistic response simulation
- **Load Testing**: Configurable success rates and delays
- **Error Simulation**: Various error scenarios
- **Performance Testing**: Controlled timing simulation

## Performance Considerations

### Optimization Strategies

1. **Provider Caching**: Factory caches provider instances
2. **Response Caching**: Common responses cached where appropriate
3. **Database Optimization**: Efficient queries and indexing
4. **Monitoring Integration**: Performance metrics tracking

### Scalability Features

1. **Horizontal Scaling**: Stateless design supports multiple instances
2. **Provider Addition**: Easy to add new payment gateways
3. **Operation Extension**: Simple to add new payment operations
4. **Configuration Management**: Environment-specific provider settings

## Security Implementation

### Multi-Layer Security

1. **Input Validation**: DTO validation at controller level
2. **Webhook Verification**: Signature validation for all providers
3. **Error Sanitization**: Sensitive data not exposed in errors
4. **Audit Logging**: Comprehensive monitoring and logging

### Security Flow

```
Request → Validation → Authentication → Authorization → Processing → Logging
```

## Module Dependencies

### Dependency Graph

```
PaymentsModule
├── TypeOrmModule (Database)
├── CacheModule (Caching)
├── MonitoringModule (Logging)
└── PaymentsConfigModule (Configuration)
    ├── PaymentProviderFactory
    ├── PaymentOperationsStrategy
    ├── GatewayResponseHandler
    ├── PaymentsService
    ├── WebhookService
    └── Providers
        ├── RazorpayProvider
        ├── CashfreeProvider
        └── DemoPaymentProvider
```

## Configuration Management

### Environment-Specific Settings

```typescript
// Configuration structure
interface PaymentConfig {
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

## Monitoring and Observability

### Comprehensive Monitoring

1. **Payment Metrics**: Success rates, response times, error rates
2. **Provider Performance**: Individual gateway performance tracking
3. **Business Metrics**: Transaction volumes, revenue tracking
4. **System Health**: Resource usage, database performance

### Monitoring Points

```
Controller → Service → Strategy → Factory → Provider → Gateway API
     ↓         ↓         ↓         ↓         ↓         ↓
  HTTP logs  Business  Operation Provider  Gateway  External
             metrics   metrics   metrics   metrics  API logs
```

This architecture provides a robust, scalable, and maintainable foundation for payment processing while ensuring type safety, error handling, and comprehensive testing capabilities.
