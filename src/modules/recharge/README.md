# Recharge Module

The Recharge Module provides mobile recharge functionality with support for multiple payment providers and demo mode for testing.

## Features

- Mobile recharge for prepaid/postpaid numbers
- Demo provider for development and testing
- Operator and circle detection
- Plan validation
- Transaction tracking and status updates
- Wallet integration with balance checks
- Real-time status checking

## Architecture

### Provider Pattern

The system uses a provider pattern to support multiple recharge providers:

```
IRechargeProvider (Interface)
├── BaseRechargeProvider (Abstract Base)
└── DemoRechargeProvider (Implementation)
```

### Key Components

1. **RechargeService**: Core business logic
2. **RechargeController**: REST API endpoints  
3. **RechargeModule**: Module configuration
4. **DTOs**: Request/Response data structures
5. **Providers**: Implementation for different recharge providers

## API Endpoints

### 1. Validate Mobile Number
**POST** `/recharge/validate-number`

Validates a mobile number and returns operator details.

```json
// Request
{
  "mobileNumber": "9876543210",
  "operatorId": "JIO"
}

// Response
{
  "valid": true,
  "operatorName": "Reliance Jio",
  "circle": "Delhi",
  "message": "Valid mobile number"
}
```

### 2. Process Recharge
**POST** `/recharge/process`

Processes a mobile recharge transaction.

```json
// Request
{
  "mobileNumber": "9876543210",
  "operatorId": "JIO",
  "circleId": "DL",
  "amount": 99,
  "planId": "plan_123" // optional
}

// Response
{
  "success": true,
  "transactionId": "RCH_1703123456_ABC123",
  "providerReferenceId": "DEMO_1703123456789",
  "status": "SUCCESS",
  "message": "Recharge completed successfully",
  "operatorTransactionId": "OP_1703123456789",
  "balance": 123.45,
  "timestamp": "2023-12-21T10:30:45.678Z",
  "amount": 99,
  "mobileNumber": "9876543210",
  "operatorName": "Reliance Jio"
}
```

### 3. Check Recharge Status
**POST** `/recharge/status`

Checks the status of a recharge transaction.

```json
// Request
{
  "transactionId": "RCH_1703123456_ABC123"
}

// Response
{
  "transactionId": "RCH_1703123456_ABC123",
  "status": "SUCCESS",
  "providerReferenceId": "DEMO_1703123456789",
  "operatorTransactionId": "OP_1703123456789",
  "message": "Recharge completed successfully",
  "timestamp": "2023-12-21T10:30:45.678Z",
  "amount": 99,
  "mobileNumber": "9876543210"
}
```

### 4. Get Supported Operators
**GET** `/recharge/operators`

Returns list of supported operators.

```json
[
  {
    "id": "JIO",
    "name": "Reliance Jio", 
    "type": "prepaid"
  },
  {
    "id": "AIRTEL",
    "name": "Bharti Airtel",
    "type": "prepaid"
  }
  // ... more operators
]
```

## Demo Provider

The `DemoRechargeProvider` is included for development and testing purposes.

### Features:
- Simulates real recharge operations
- Configurable success/failure rates
- Mock operator responses
- Test transaction IDs

### Behavior:
- Always validates mobile numbers as valid
- Generates mock transaction IDs
- Returns success for amounts < 500
- Returns failure for amounts >= 500
- Provides realistic response times

## Integration

### Prerequisites

1. User authentication (JWT token required)
2. Wallet module (for balance checks)
3. Transactions module (for transaction logging)
4. Plans module (for plan validation)

### Wallet Integration

The service integrates with the wallet system:
- Checks sufficient balance before recharge
- Deducts amount after successful recharge  
- Updates wallet balance in real-time

### Transaction Logging

All recharge attempts are logged as transactions:
- Status tracking (PENDING → COMPLETED/FAILED)
- Metadata storage (mobile number, operator, etc.)
- Reference ID linking to provider

## Error Handling

Common error scenarios:

1. **Insufficient Balance**: Returns 400 with wallet balance error
2. **Invalid Mobile Number**: Returns 400 with validation error  
3. **Invalid Plan**: Returns 400 with plan validation error
4. **Provider Error**: Returns 500 with provider-specific error
5. **Transaction Not Found**: Returns 404 for status checks

## Status Flow

```
PENDING → PROCESSING → SUCCESS/FAILED
     ↓
   CANCELLED (if timeout)
```

## Configuration

The module can be configured with different providers:

```typescript
// recharge.service.ts
private initializeProviders() {
  // Add demo provider
  const demoProvider = new DemoRechargeProvider();
  this.providers.set(demoProvider.getName(), demoProvider);
  
  // Add real providers in production
  // const realProvider = new RealRechargeProvider(config);
  // this.providers.set(realProvider.getName(), realProvider);
}
```

## Testing

### Unit Tests

Run the included unit tests:

```bash
npm test recharge.controller.spec.ts
```

### Manual Testing

Use the demo provider to test the complete flow:

1. **Validate Number**: Test with different mobile numbers
2. **Process Recharge**: Test with various amounts (< 500 success, >= 500 failure)
3. **Check Status**: Verify transaction status updates
4. **Error Cases**: Test insufficient balance, invalid plans

### Curl Examples

```bash
# Validate mobile number
curl -X POST http://localhost:3000/recharge/validate-number \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -d '{"mobileNumber":"9876543210","operatorId":"JIO"}'

# Process recharge  
curl -X POST http://localhost:3000/recharge/process \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -d '{
    "mobileNumber": "9876543210",
    "operatorId": "JIO", 
    "circleId": "DL",
    "amount": 99
  }'

# Check status
curl -X POST http://localhost:3000/recharge/status \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN" \
  -d '{"transactionId":"RCH_1703123456_ABC123"}'

# Get operators
curl -X GET http://localhost:3000/recharge/operators \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

## Adding New Providers

To add a new recharge provider:

1. **Create Provider Class**:
```typescript
export class NewRechargeProvider extends BaseRechargeProvider {
  getName(): string {
    return 'NewProvider';
  }
  
  // Implement required methods...
}
```

2. **Register Provider**:
```typescript
// In RechargeService.initializeProviders()
const newProvider = new NewRechargeProvider(config);
this.providers.set(newProvider.getName(), newProvider);
```

3. **Configure Selection Logic**:
```typescript
private getProviderForOperator(operatorId: string): IRechargeProvider {
  // Add logic to select provider based on operator
  return this.providers.get('NewProvider');
}
```

## Security Considerations

1. **Authentication**: All endpoints require valid JWT token
2. **Rate Limiting**: Protected by application-level rate limiting
3. **Input Validation**: All DTOs include validation rules
4. **Balance Verification**: Wallet balance checked before processing
5. **Transaction Logging**: All activities logged for audit trail

## Monitoring

The service includes comprehensive logging:
- Transaction initiation and completion
- Provider responses
- Error conditions
- Performance metrics

Use structured logging to monitor:
- Recharge success rates
- Provider performance
- Error frequency
- Transaction volumes

## Future Enhancements

Planned improvements:

1. **Multiple Provider Support**: Route to best provider based on operator
2. **Retry Logic**: Automatic retry for failed transactions
3. **Webhook Support**: Real-time status updates from providers
4. **Caching**: Cache operator and plan data
5. **Analytics**: Detailed reporting and analytics
6. **Scheduled Recharges**: Support for recurring recharges
7. **Bill Payments**: Extend to support utility bill payments
