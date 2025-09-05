# Demo Payment Provider - Complete Testing Guide

## Overview

The Demo Payment Provider is a comprehensive simulation system designed for development, testing, and debugging payment workflows. It provides realistic payment gateway behavior without requiring actual payment gateway credentials or processing real money.

## Features

- ✅ **Realistic Simulation**: Mimics real payment gateway responses with realistic delays (100-1500ms)
- ✅ **Configurable Success Rate**: Adjust success/failure rates (0-100%) for testing different scenarios
- ✅ **In-Memory Database**: Stores payment data for session-based testing and verification
- ✅ **Webhook Simulation**: Supports webhook testing with signature validation
- ✅ **Refund Support**: Complete refund functionality testing
- ✅ **Statistics Tracking**: Real-time payment statistics and performance monitoring
- ✅ **Concurrent Processing**: Handles multiple simultaneous payments
- ✅ **Error Simulation**: Various realistic error conditions and messages
- ✅ **Payment Methods**: Random payment method simulation (UPI, Card, NetBanking, Wallet)
- ✅ **Development Tools**: Database management and configuration APIs

## API Endpoints

### 1. Create Payment

```bash
POST /payments
Content-Type: application/json

{
  "transactionId": "txn_123456789",
  "userId": "user_123",
  "amount": 10000,
  "gateway": "DEMO",
  "currency": "INR",
  "description": "Test payment"
}
```

**Successful Response:**
```json
{
  "id": "payment_uuid",
  "transactionId": "txn_123456789",
  "userId": "user_123",
  "amount": 10000,
  "currency": "INR",
  "gateway": "DEMO",
  "status": "SUCCESS",
  "gatewayPaymentId": "demo_pay_1234567890_abc123",
  "gatewayResponse": {
    "gateway": "demo",
    "merchant_id": "demo_merchant",
    "payment_method": "upi",
    "transaction_id": "txn_123456789",
    "created_at": "2025-09-05T21:52:39.550Z"
  }
}
```

**Failed Response:**
```json
{
  "id": "payment_uuid",
  "transactionId": "txn_123456789",
  "userId": "user_123",
  "amount": 10000,
  "currency": "INR",
  "gateway": "DEMO",
  "status": "FAILED",
  "gatewayPaymentId": "demo_pay_1234567890_abc123",
  "error": "Insufficient funds",
  "gatewayResponse": {
    "gateway": "demo",
    "merchant_id": "demo_merchant",
    "payment_method": "card",
    "transaction_id": "txn_123456789",
    "created_at": "2025-09-05T21:52:39.550Z"
  }
}
```

### 2. Verify Payment

```bash
POST /payments/{paymentId}/verify
```

**Response:**
```json
{
  "success": true,
  "paymentId": "demo_pay_1234567890_abc123",
  "orderId": "demo_order_txn_123456789",
  "amount": 10000,
  "status": "SUCCESS",
  "verified": true,
  "gatewayData": {
    "gateway": "demo",
    "verified_at": "2025-09-05T21:52:40.123Z",
    "signature_valid": true,
    "payment_method": "upi"
  }
}
```

### 3. Process Refund

```bash
POST /payments/{paymentId}/refund
Content-Type: application/json

{
  "amount": 5000,
  "reason": "Customer request"
}
```

**Response:**
```json
{
  "success": true,
  "refundId": "demo_rfnd_1234567890_xyz789",
  "paymentId": "demo_pay_1234567890_abc123",
  "amount": 5000,
  "status": "processed"
}
```

### 4. Demo Provider Specific Endpoints

#### Get Statistics
```bash
GET /payments/demo/stats
```

**Response:**
```json
{
  "total": 25,
  "successful": 20,
  "failed": 5,
  "refunded": 2,
  "totalAmount": 125000,
  "successRate": 80
}
```

#### Update Success Rate
```bash
POST /payments/demo/success-rate/{rate}
# Example: POST /payments/demo/success-rate/0.8 (80% success rate)
```

**Response:**
```json
{
  "message": "Demo success rate updated to 80%",
  "newRate": 0.8,
  "previousRate": 0.9
}
```

#### Get Database Contents
```bash
GET /payments/demo/database
```

**Response:**
```json
{
  "count": 25,
  "payments": [
    {
      "paymentId": "demo_pay_1234567890_abc123",
      "orderId": "demo_order_txn_123456789",
      "amount": 10000,
      "status": "SUCCESS",
      "createdAt": "2025-09-05T21:52:39.550Z"
    }
  ]
}
```

#### Clear Database
```bash
DELETE /payments/demo/database
```

**Response:**
```json
{
  "message": "Demo database cleared successfully",
  "previousCount": 25
}
```

### 5. Webhook Processing

```bash
POST /payments/webhook/demo
Content-Type: application/json

{
  "payload": {
    "payment_id": "demo_pay_1234567890_abc123",
    "status": "success",
    "amount": 10000
  },
  "signature": "demo_signature",
  "rawBody": "{\"payment_id\":\"demo_pay_1234567890_abc123\",\"status\":\"success\"}"
}
```

**Valid Webhook Response:**
```json
{
  "success": true,
  "message": "Webhook processed successfully",
  "data": {
    "signature_valid": true,
    "payload_processed": true,
    "processed_at": "2025-09-05T21:52:41.123Z"
  }
}
```

**Invalid Webhook Response:**
```json
{
  "success": false,
  "error": "Invalid webhook signature"
}
```

### 2. Get Available Providers

```bash
GET /payments/providers
```

**Response:**
```json
{
  "providers": ["razorpay", "cashfree", "demo"]
}
```

### 3. Demo-Specific Endpoints

#### Get Demo Statistics

```bash
GET /payments/demo/stats
```

**Response:**
```json
{
  "total": 15,
  "successful": 13,
  "failed": 2,
  "refunded": 1,
  "totalAmount": 150000,
  "successRate": 86.67
}
```

#### Set Success Rate

```bash
PUT /payments/demo/success-rate/0.8
```

**Response:**
```json
{
  "message": "Demo success rate set to 80%"
}
```

#### Clear Demo Database

```bash
DELETE /payments/demo/database
```

**Response:**
```json
{
  "message": "Demo database cleared successfully"
}
```

### 4. Process Refund

```bash
POST /payments/refund
Content-Type: application/json

{
  "paymentId": "payment_uuid",
  "amount": 5000,
  "reason": "Customer request"
}
```

### 5. Webhook Testing

```bash
POST /payments/webhook/demo
Content-Type: application/json

{
  "event": "payment.success",
  "payment_id": "demo_pay_1234567890_abc123",
  "signature": "demo_signature",
  "data": {
    "status": "success"
  }
}
```

## Testing Scenarios

### 1. **Success Flow Testing**

```bash
# Set high success rate
curl -X PUT http://localhost:3000/payments/demo/success-rate/0.95

# Create payment
curl -X POST http://localhost:3000/payments \\
  -H "Content-Type: application/json" \\
  -d '{
    "transactionId": "test_001",
    "userId": "user_001",
    "amount": 10000,
    "gateway": "demo"
  }'
```

### 2. **Failure Flow Testing**

```bash
# Set low success rate
curl -X PUT http://localhost:3000/payments/demo/success-rate/0.1

# Create multiple payments to test failures
for i in {1..5}; do
  curl -X POST http://localhost:3000/payments \\
    -H "Content-Type: application/json" \\
    -d "{
      \"transactionId\": \"test_$i\",
      \"userId\": \"user_001\",
      \"amount\": 10000,
      \"gateway\": \"demo\"
    }"
done
```

### 3. **Refund Testing**

```bash
# Create successful payment first
PAYMENT_ID=$(curl -X POST http://localhost:3000/payments \\
  -H "Content-Type: application/json" \\
  -d '{
    "transactionId": "refund_test",
    "userId": "user_001", 
    "amount": 10000,
    "gateway": "demo"
  }' | jq -r '.id')

# Process refund
curl -X POST http://localhost:3000/payments/refund \\
  -H "Content-Type: application/json" \\
  -d "{
    \"paymentId\": \"$PAYMENT_ID\",
    \"amount\": 10000,
    \"reason\": \"Test refund\"
  }"
```

### 4. **Statistics Monitoring**

```bash
# Check stats
curl http://localhost:3000/payments/demo/stats

# Clear database and start fresh
curl -X DELETE http://localhost:3000/payments/demo/database
```

## Development Workflow

### 1. **Initial Setup**

```bash
# Check available providers
curl http://localhost:3000/payments/providers

# Set demo success rate for testing
curl -X PUT http://localhost:3000/payments/demo/success-rate/0.9
```

### 2. **Testing Payment Flow**

```typescript
// Example integration test
describe('Payment Flow', () => {
  beforeEach(async () => {
    // Clear demo database before each test
    await request(app.getHttpServer())
      .delete('/payments/demo/database')
      .expect(200);
  });

  it('should create successful payment', async () => {
    // Set high success rate
    await request(app.getHttpServer())
      .put('/payments/demo/success-rate/1.0')
      .expect(200);

    const payment = await request(app.getHttpServer())
      .post('/payments')
      .send({
        transactionId: 'test_123',
        userId: 'user_123',
        amount: 10000,
        gateway: 'demo',
      })
      .expect(201);

    expect(payment.body.status).toBe('success');
  });
});
```

### 3. **Frontend Integration**

```javascript
// Example frontend integration
const createPayment = async (paymentData) => {
  try {
    const response = await fetch('/api/payments', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        ...paymentData,
        gateway: 'demo', // Use demo gateway for development
      }),
    });

    const result = await response.json();
    
    if (result.status === 'success') {
      console.log('Payment successful:', result);
      // Handle success
    } else {
      console.log('Payment failed:', result);
      // Handle failure
    }
  } catch (error) {
    console.error('Payment error:', error);
  }
};
```

## Error Simulation

The demo provider simulates various error conditions:

- **Insufficient funds**
- **Card declined**
- **Network timeout**
- **Invalid OTP**
- **Transaction limit exceeded**
- **Bank server error**

## Best Practices

### 1. **Environment-Specific Usage**

```typescript
// Use demo provider only in development
const getPaymentGateway = () => {
  return process.env.NODE_ENV === 'development' ? 'demo' : 'razorpay';
};
```

### 2. **Testing Coverage**

- Test both success and failure scenarios
- Verify webhook handling
- Test refund functionality
- Monitor payment statistics

### 3. **Data Management**

- Clear demo database between test suites
- Use consistent test data
- Monitor success rates during testing

## Production Notes

⚠️ **Important**: The demo provider is for development only and should never be used in production environments. Always use real payment gateways (Razorpay, Cashfree) in production.

}
```

## Comprehensive Testing Guide

### Quick Start Testing

#### 1. **Standalone Testing Script**

We've created a comprehensive standalone testing script that works without any configuration issues:

```bash
# Run the standalone test script
node test-demo-payments.js
```

**Expected Output:**
```
🚀 Starting Demo Payment Provider Tests

📝 Testing Basic Payment Flow...
✅ Payment created: { paymentId: 'demo_pay_1757109159123_3c7yo85v4', status: 'SUCCESS', success: true }
✅ Verification: { verified: true, status: 'SUCCESS' }

🌐 Testing Webhook Processing...
✅ Valid webhook: { success: true, message: 'Webhook processed successfully' }
❌ Invalid webhook: { success: false, error: 'Invalid webhook signature' }

🏃‍♂️ Testing Concurrent Payments...
✅ Created 10 payments in 297ms
📊 Success rate: 8/10
📈 Statistics: { total: 20, successful: 16, failed: 4, successRate: 80 }

⚙️ Testing Configuration Changes...
✅ Payment with 100% rate: SUCCESS
✅ Payment with 0% rate: FAILED

🎉 All tests completed successfully!
```

#### 2. **Manual API Testing**

Start your development server and test endpoints manually:

```bash
# Start the server
yarn start:dev
```

**Basic Payment Flow Test:**
```bash
# 1. Create a payment
curl -X POST http://localhost:3000/payments \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "test-'$(date +%s)'",
    "userId": "user-123",
    "amount": 1000,
    "gateway": "DEMO",
    "currency": "INR",
    "description": "Manual test payment"
  }'

# 2. Get demo statistics
curl http://localhost:3000/payments/demo/stats

# 3. Update success rate to 100%
curl -X POST http://localhost:3000/payments/demo/success-rate/1.0

# 4. Create another payment (should succeed)
curl -X POST http://localhost:3000/payments \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "test-success-'$(date +%s)'",
    "userId": "user-123",
    "amount": 2000,
    "gateway": "DEMO",
    "currency": "INR",
    "description": "100% success test"
  }'

# 5. Set success rate to 0%
curl -X POST http://localhost:3000/payments/demo/success-rate/0.0

# 6. Create a payment (should fail)
curl -X POST http://localhost:3000/payments \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "test-fail-'$(date +%s)'",
    "userId": "user-123",
    "amount": 500,
    "gateway": "DEMO",
    "currency": "INR",
    "description": "0% success test"
  }'
```

#### 3. **Performance Testing**

Test concurrent payment processing:

```bash
# Test with multiple curl requests
for i in {1..10}; do
  curl -X POST http://localhost:3000/payments \
    -H "Content-Type: application/json" \
    -d "{
      \"transactionId\": \"concurrent-test-$i-$(date +%s)\",
      \"userId\": \"user-$i\",
      \"amount\": $((1000 + i * 100)),
      \"gateway\": \"DEMO\",
      \"currency\": \"INR\",
      \"description\": \"Concurrent test payment $i\"
    }" &
done
wait

# Check statistics after concurrent tests
curl http://localhost:3000/payments/demo/stats
```

### Testing Scenarios

#### 1. **Success Rate Testing**

```bash
# Test different success rates
success_rates=(0.0 0.2 0.5 0.8 1.0)

for rate in "${success_rates[@]}"; do
  echo "Testing with $rate success rate..."
  
  # Set success rate
  curl -X POST http://localhost:3000/payments/demo/success-rate/$rate
  
  # Create 5 payments
  for i in {1..5}; do
    curl -X POST http://localhost:3000/payments \
      -H "Content-Type: application/json" \
      -d "{
        \"transactionId\": \"rate-test-$rate-$i-$(date +%s)\",
        \"userId\": \"user-$i\",
        \"amount\": 1000,
        \"gateway\": \"DEMO\",
        \"currency\": \"INR\",
        \"description\": \"Rate test $rate payment $i\"
      }"
  done
  
  # Check statistics
  echo "Statistics for $rate success rate:"
  curl http://localhost:3000/payments/demo/stats
  echo -e "\n"
done
```

#### 2. **Webhook Testing**

```bash
# Test valid webhook
curl -X POST http://localhost:3000/payments/webhook/demo \
  -H "Content-Type: application/json" \
  -d '{
    "payload": {
      "payment_id": "demo_pay_123",
      "status": "success",
      "amount": 1000
    },
    "signature": "demo_signature",
    "rawBody": "{\"payment_id\":\"demo_pay_123\",\"status\":\"success\"}"
  }'

# Test invalid webhook signature
curl -X POST http://localhost:3000/payments/webhook/demo \
  -H "Content-Type: application/json" \
  -d '{
    "payload": {
      "payment_id": "demo_pay_123",
      "status": "success"
    },
    "signature": "invalid_signature",
    "rawBody": "{\"payment_id\":\"demo_pay_123\",\"status\":\"success\"}"
  }'
```

#### 3. **Refund Testing**

```bash
# First create a successful payment
curl -X POST http://localhost:3000/payments/demo/success-rate/1.0

payment_response=$(curl -s -X POST http://localhost:3000/payments \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "refund-test-'$(date +%s)'",
    "userId": "user-123",
    "amount": 5000,
    "gateway": "DEMO",
    "currency": "INR",
    "description": "Refund test payment"
  }')

# Extract payment ID (you might need to parse JSON)
payment_id=$(echo $payment_response | grep -o '"id":"[^"]*"' | cut -d'"' -f4)

# Process refund
curl -X POST http://localhost:3000/payments/$payment_id/refund \
  -H "Content-Type: application/json" \
  -d '{
    "amount": 2500,
    "reason": "Customer request"
  }'
```

### Development Workflow Testing

#### **Daily Development Testing Script**

```bash
#!/bin/bash
# daily-test.sh - Run this script daily during development

echo "🚀 Starting Daily Development Tests..."

# 1. Clear previous test data
curl -X DELETE http://localhost:3000/payments/demo/database

# 2. Set realistic success rate
curl -X POST http://localhost:3000/payments/demo/success-rate/0.9

# 3. Test basic functionality
node test-demo-payments.js

# 4. Test API endpoints
echo "Testing API endpoints..."
curl -X POST http://localhost:3000/payments \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "daily-test-'$(date +%s)'",
    "userId": "dev-user",
    "amount": 1000,
    "gateway": "DEMO",
    "currency": "INR",
    "description": "Daily development test"
  }'

# 5. Check final statistics
echo "Final statistics:"
curl http://localhost:3000/payments/demo/stats

echo "✅ Daily tests completed!"
```

### Error Simulation Testing

The demo provider simulates various realistic errors:

```bash
# Set low success rate to trigger errors
curl -X POST http://localhost:3000/payments/demo/success-rate/0.3

# Create multiple payments to see different error messages
for i in {1..10}; do
  echo "Creating payment $i..."
  curl -X POST http://localhost:3000/payments \
    -H "Content-Type: application/json" \
    -d "{
      \"transactionId\": \"error-test-$i-$(date +%s)\",
      \"userId\": \"user-$i\",
      \"amount\": 1000,
      \"gateway\": \"DEMO\",
      \"currency\": \"INR\",
      \"description\": \"Error simulation test $i\"
    }"
  echo -e "\n"
done
```

**Common Error Messages You'll See:**
- Insufficient funds
- Card declined
- Network timeout
- Invalid OTP
- Transaction limit exceeded
- Bank server error

### Performance Testing

#### **Concurrent Payment Testing**

```bash
# Test 50 concurrent payments
echo "Testing 50 concurrent payments..."
start_time=$(date +%s%3N)

for i in {1..50}; do
  curl -s -X POST http://localhost:3000/payments \
    -H "Content-Type: application/json" \
    -d "{
      \"transactionId\": \"perf-test-$i-$(date +%s)\",
      \"userId\": \"user-$i\",
      \"amount\": $((500 + i * 10)),
      \"gateway\": \"DEMO\",
      \"currency\": \"INR\",
      \"description\": \"Performance test payment $i\"
    }" &
done
wait

end_time=$(date +%s%3N)
duration=$((end_time - start_time))

echo "✅ 50 concurrent payments completed in ${duration}ms"
curl http://localhost:3000/payments/demo/stats
```

### Frontend Integration Testing

```javascript
// Example frontend testing code
const testDemoPayments = async () => {
  // Set success rate for testing
  await fetch('/payments/demo/success-rate/1.0', { method: 'POST' });
  
  // Test successful payment
  const successResponse = await fetch('/payments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      transactionId: `frontend-test-${Date.now()}`,
      userId: 'test-user',
      amount: 1000,
      gateway: 'DEMO',
      currency: 'INR',
      description: 'Frontend integration test'
    })
  });
  
  const payment = await successResponse.json();
  console.log('Payment created:', payment);
  
  // Test payment verification
  const verifyResponse = await fetch(`/payments/${payment.id}/verify`, {
    method: 'POST'
  });
  
  const verification = await verifyResponse.json();
  console.log('Verification result:', verification);
  
  // Get final statistics
  const statsResponse = await fetch('/payments/demo/stats');
  const stats = await statsResponse.json();
  console.log('Final stats:', stats);
};
```

### Testing Checklist

#### Before Each Development Session:
- [ ] Start development server (`yarn start:dev`)
- [ ] Run standalone test script (`node test-demo-payments.js`)
- [ ] Clear demo database (`curl -X DELETE http://localhost:3000/payments/demo/database`)
- [ ] Set appropriate success rate for testing

#### After Implementing New Features:
- [ ] Test happy path (100% success rate)
- [ ] Test error scenarios (0% success rate)
- [ ] Test mixed scenarios (50% success rate)
- [ ] Verify webhook processing
- [ ] Check refund functionality
- [ ] Validate statistics tracking

#### Before Committing Code:
- [ ] Run all demo tests
- [ ] Verify API endpoints work correctly
- [ ] Check error handling
- [ ] Validate performance (concurrent requests)
- [ ] Ensure cleanup (clear test data)

### Monitoring and Debugging

```bash
# Monitor payment statistics in real-time
watch -n 2 'curl -s http://localhost:3000/payments/demo/stats | json_pp'

# Monitor response times
time curl -X POST http://localhost:3000/payments \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "timing-test-'$(date +%s)'",
    "userId": "user-123",
    "amount": 1000,
    "gateway": "DEMO",
    "currency": "INR",
    "description": "Response time test"
  }'
```

## Testing Examples and Use Cases

### 1. **Complete Development Flow Example**

```bash
# Example of testing a complete payment feature during development

echo "🚀 Testing Complete Payment Feature..."

# Step 1: Setup - Clear and configure
curl -X DELETE http://localhost:3000/payments/demo/database
curl -X POST http://localhost:3000/payments/demo/success-rate/0.9

# Step 2: Test happy path
echo "Testing successful payment flow..."
successful_payment=$(curl -s -X POST http://localhost:3000/payments \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "feature-test-success-'$(date +%s)'",
    "userId": "feature-user",
    "amount": 2000,
    "gateway": "DEMO",
    "currency": "INR",
    "description": "Feature test - success scenario"
  }')

echo "✅ Successful payment created"

# Step 3: Test error handling
echo "Testing error handling..."
curl -X POST http://localhost:3000/payments/demo/success-rate/0.0
error_payment=$(curl -s -X POST http://localhost:3000/payments \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "feature-test-error-'$(date +%s)'",
    "userId": "feature-user",
    "amount": 1000,
    "gateway": "DEMO",
    "currency": "INR",
    "description": "Feature test - error scenario"
  }')

echo "✅ Error handling tested"

# Step 4: Test verification
echo "Testing payment verification..."
payment_id=$(echo $successful_payment | grep -o '"gatewayPaymentId":"[^"]*"' | cut -d'"' -f4)
if [ ! -z "$payment_id" ]; then
  verification=$(curl -s -X POST http://localhost:3000/payments/$payment_id/verify)
  echo "✅ Payment verification tested"
fi

# Step 5: Get final statistics
echo "Final test statistics:"
curl http://localhost:3000/payments/demo/stats

echo "🎉 Complete feature testing finished!"
```

### 2. **Load Testing Example**

```bash
# Example load testing script

echo "🏋️ Starting Load Testing..."

# Configure for testing
curl -X DELETE http://localhost:3000/payments/demo/database
curl -X POST http://localhost:3000/payments/demo/success-rate/0.8

# Test parameters
total_payments=100
concurrent_batch=20

echo "Testing $total_payments payments in batches of $concurrent_batch..."

for batch in $(seq 1 $((total_payments / concurrent_batch))); do
  echo "Processing batch $batch..."
  batch_start=$(date +%s%3N)
  
  for i in $(seq 1 $concurrent_batch); do
    payment_id=$(( (batch - 1) * concurrent_batch + i ))
    curl -s -X POST http://localhost:3000/payments \
      -H "Content-Type: application/json" \
      -d "{
        \"transactionId\": \"load-test-$payment_id-$(date +%s)\",
        \"userId\": \"user-$payment_id\",
        \"amount\": $((1000 + payment_id * 10)),
        \"gateway\": \"DEMO\",
        \"currency\": \"INR\",
        \"description\": \"Load test payment $payment_id\"
      }" &
  done
  wait
  
  batch_end=$(date +%s%3N)
  batch_duration=$((batch_end - batch_start))
  echo "Batch $batch completed in ${batch_duration}ms"
done

echo "📊 Final load test results:"
curl http://localhost:3000/payments/demo/stats

echo "✅ Load testing completed!"
```

## Troubleshooting

### Common Issues and Solutions

#### 1. **Server Not Responding**
```bash
# Check if server is running
curl -f http://localhost:3000/health || echo "Server not running - start with: yarn start:dev"
```

#### 2. **Demo Provider Not Working**
```bash
# Verify demo provider is enabled
curl http://localhost:3000/payments/demo/stats
# Should return JSON with statistics
```

#### 3. **Module Resolution Issues**
If you encounter Jest/testing issues:
```bash
# Use the standalone test script instead
node test-demo-payments.js
```

#### 4. **Performance Issues**
```bash
# Check current database size
curl http://localhost:3000/payments/demo/database | jq '.count'

# Clear if too large
curl -X DELETE http://localhost:3000/payments/demo/database
```

### Advanced Testing Scenarios

#### 1. **Stress Testing**
```bash
# Extreme concurrent load test
echo "🚀 Stress testing with 200 concurrent payments..."

curl -X POST http://localhost:3000/payments/demo/success-rate/0.7

for i in {1..200}; do
  curl -s -X POST http://localhost:3000/payments \
    -H "Content-Type: application/json" \
    -d "{
      \"transactionId\": \"stress-$i-$(date +%s)\",
      \"userId\": \"stress-user-$i\",
      \"amount\": $((100 + i)),
      \"gateway\": \"DEMO\",
      \"currency\": \"INR\",
      \"description\": \"Stress test $i\"
    }" &
  
  # Add small delays every 50 requests
  if [ $((i % 50)) -eq 0 ]; then
    wait
    echo "Processed $i payments..."
    sleep 0.5
  fi
done
wait

echo "✅ Stress test completed!"
curl http://localhost:3000/payments/demo/stats
```

#### 2. **Edge Case Testing**
```bash
# Test edge cases
echo "🔍 Testing edge cases..."

# Very large amounts
curl -X POST http://localhost:3000/payments \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "edge-large-'$(date +%s)'",
    "userId": "edge-user",
    "amount": 999999999,
    "gateway": "DEMO",
    "currency": "INR",
    "description": "Edge case - large amount"
  }'

# Very small amounts  
curl -X POST http://localhost:3000/payments \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "edge-small-'$(date +%s)'",
    "userId": "edge-user",
    "amount": 1,
    "gateway": "DEMO",
    "currency": "INR",
    "description": "Edge case - small amount"
  }'

# Long descriptions
curl -X POST http://localhost:3000/payments \
  -H "Content-Type: application/json" \
  -d '{
    "transactionId": "edge-long-'$(date +%s)'",
    "userId": "edge-user",
    "amount": 1000,
    "gateway": "DEMO",
    "currency": "INR",
    "description": "Edge case with very long description that might test string handling and validation logic in the payment processing system to ensure it handles extended text properly without errors or truncation issues"
  }'
```

This comprehensive testing guide provides everything you need to thoroughly test your payment system using the demo provider!

## Best Practices
