# Payment System Testing Guide

## Overview
This guide provides comprehensive testing strategies for your NestJS payment system with the demo payment provider.

## Testing Strategy Recommendations

### 1. **Unit Tests** (Priority: HIGH)
Test individual components in isolation.

**Demo Provider Tests:**
```bash
# Run demo provider unit tests
yarn test src/modules/payments/providers/demo.provider.spec.ts
```

**Coverage Areas:**
- ✅ Payment creation with various scenarios
- ✅ Payment verification logic
- ✅ Webhook signature validation
- ✅ Refund processing
- ✅ Configuration management
- ✅ Error handling

### 2. **Integration Tests** (Priority: HIGH)
Test how services work together.

**Service Integration Tests:**
```bash
# Run payments service tests
yarn test src/modules/payments/payments.service.spec.ts
```

**Coverage Areas:**
- ✅ Service-Provider interaction
- ✅ Database operations
- ✅ Cache management
- ✅ Transaction handling

### 3. **Manual Testing** (Priority: MEDIUM)
Interactive testing for development.

**Demo Flow Tests:**
```bash
# Run manual testing suite
yarn test test/demo-payment-test.spec.ts
```

**Test Scenarios:**
- ✅ Complete payment flow
- ✅ Webhook processing
- ✅ Refund workflows
- ✅ Configuration changes

### 4. **Performance Tests** (Priority: MEDIUM)
Ensure system can handle load.

**Load Testing:**
```bash
# Run performance tests
yarn test test/performance-test.spec.ts
```

**Performance Metrics:**
- ✅ Concurrent payment creation
- ✅ High volume processing
- ✅ Verification stress testing
- ✅ Memory usage analysis

### 5. **API Testing** (Priority: HIGH)
Test HTTP endpoints directly.

**Using curl/Postman:**

**Create Payment:**
```bash
curl -X POST http://localhost:3000/payments \\
  -H "Content-Type: application/json" \\
  -d '{
    "transactionId": "test-123",
    "userId": "user-123",
    "amount": 1000,
    "gateway": "DEMO",
    "currency": "INR",
    "description": "Test payment"
  }'
```

**Verify Payment:**
```bash
curl -X POST http://localhost:3000/payments/{paymentId}/verify
```

**Get Demo Stats:**
```bash
curl -X GET http://localhost:3000/payments/demo/stats
```

**Update Success Rate:**
```bash
curl -X POST http://localhost:3000/payments/demo/success-rate/0.8
```

**Process Webhook:**
```bash
curl -X POST http://localhost:3000/payments/webhook/demo \\
  -H "Content-Type: application/json" \\
  -d '{
    "payload": {"payment_id": "demo_pay_123", "status": "success"},
    "signature": "demo_signature",
    "rawBody": "{\\"payment_id\\": \\"demo_pay_123\\", \\"status\\": \\"success\\"}"
  }'
```

## Development Testing Workflow

### 1. **Quick Development Tests**
For rapid iteration during development:

```bash
# Start the application
yarn start:dev

# In another terminal, run quick tests
yarn test --testNamePattern="Demo Payment Provider Manual Testing"
```

### 2. **Feature Testing**
When adding new features:

```bash
# Run all payment-related tests
yarn test src/modules/payments/

# Run specific test suites
yarn test --testNamePattern="createPayment"
yarn test --testNamePattern="verifyPayment"
yarn test --testNamePattern="processWebhook"
```

### 3. **Pre-commit Testing**
Before committing code:

```bash
# Run full test suite
yarn test

# Run tests with coverage
yarn test:cov

# Run linting
yarn lint

# Run formatting
yarn format
```

## Testing Scenarios by Use Case

### Payment Creation Testing
- ✅ Valid payment data
- ✅ Invalid payment data (missing fields, negative amounts)
- ✅ Different payment gateways
- ✅ Currency variations
- ✅ Large amounts
- ✅ Concurrent creation

### Payment Verification Testing
- ✅ Existing payments
- ✅ Non-existent payments
- ✅ Failed payments
- ✅ Timeout scenarios
- ✅ Invalid payment IDs

### Webhook Testing
- ✅ Valid signatures
- ✅ Invalid signatures
- ✅ Malformed payloads
- ✅ Different payment statuses
- ✅ Replay attacks

### Demo Provider Specific Testing
- ✅ Success rate configuration (0%, 50%, 100%)
- ✅ Database operations (clear, stats)
- ✅ Payment method simulation
- ✅ Error message variations
- ✅ Timing simulation

## Performance Testing Guidelines

### Load Testing Targets
- **Concurrent Payments:** 100+ simultaneous payments
- **Throughput:** 50+ payments/second
- **Response Time:** <500ms average
- **Memory Usage:** <100MB increase per 1000 payments

### Stress Testing Scenarios
```bash
# High concurrency test
yarn test --testNamePattern="concurrent payment creation"

# Volume test
yarn test --testNamePattern="high volume payment processing"

# Memory test
yarn test --testNamePattern="memory usage with large datasets"
```

## Debugging and Monitoring

### Log Analysis
```bash
# Enable debug logging
DEBUG=payments:* yarn start:dev

# Check payment logs
tail -f logs/payments.log
```

### Demo Provider Debugging
```bash
# Get current statistics
curl http://localhost:3000/payments/demo/stats

# Check database contents
curl http://localhost:3000/payments/demo/database

# Clear and reset
curl -X DELETE http://localhost:3000/payments/demo/database
```

## Continuous Integration Testing

### GitHub Actions / CI Pipeline
```yaml
# Add to .github/workflows/test.yml
- name: Run Payment Tests
  run: |
    yarn test src/modules/payments/
    yarn test test/demo-payment-test.spec.ts
    yarn test test/performance-test.spec.ts
```

### Test Data Management
- Use UUID-based transaction IDs for uniqueness
- Clean up test data after each test suite
- Use different user IDs for isolation
- Mock external dependencies in CI

## Security Testing

### Payment Security Tests
- ✅ Webhook signature validation
- ✅ SQL injection prevention
- ✅ Input sanitization
- ✅ Rate limiting
- ✅ Authentication/authorization

### Demo Provider Security
- ✅ Signature validation logic
- ✅ Input validation
- ✅ Error message sanitization
- ✅ Configuration access control

## Test Environment Setup

### Local Development
```bash
# Clone and setup
git clone <repo>
cd onepe_be
yarn install

# Setup test database
yarn migration:run

# Start application
yarn start:dev

# Run tests
yarn test
```

### Docker Testing
```bash
# Build test image
docker build -t onepe-test .

# Run tests in container
docker run --rm onepe-test yarn test
```

## Test Data and Fixtures

### Sample Test Data
```typescript
const samplePayment = {
  transactionId: 'test-' + Date.now(),
  userId: 'user-123',
  amount: 1000,
  gateway: PaymentGateway.DEMO,
  currency: 'INR',
  description: 'Test payment'
};

const sampleWebhook = {
  payload: { payment_id: 'demo_pay_123', status: 'success' },
  signature: 'demo_signature',
  rawBody: JSON.stringify({ payment_id: 'demo_pay_123', status: 'success' })
};
```

## Recommended Testing Tools

### Primary Tools
- **Jest** - Unit and integration testing
- **Supertest** - HTTP endpoint testing
- **NestJS Testing** - Dependency injection testing

### Additional Tools
- **Artillery** - Load testing
- **Postman** - API testing
- **k6** - Performance testing
- **Newman** - Automated Postman testing

## Best Practices

1. **Test Isolation** - Each test should be independent
2. **Data Cleanup** - Clean up test data after each test
3. **Mock External Services** - Don't call real payment gateways in tests
4. **Use Demo Provider** - Use demo provider for development/testing
5. **Test Edge Cases** - Test boundary conditions and error scenarios
6. **Performance Monitoring** - Track test execution time
7. **Documentation** - Document test scenarios and expected outcomes
8. **Continuous Testing** - Run tests on every commit

## Next Steps

1. **Set up CI/CD pipeline** with automated testing
2. **Implement real payment gateway tests** (with sandboxes)
3. **Add monitoring and alerting** for payment failures
4. **Create performance benchmarks** and tracking
5. **Implement security testing** automation
6. **Add integration tests** with frontend applications

---

This testing strategy provides comprehensive coverage for your payment system development and production readiness.
