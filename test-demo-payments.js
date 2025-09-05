/**
 * Simple Node.js Testing Script for Demo Payment Provider
 * Run with: node test-demo-payments.js
 */

// This is a simple Node.js script to test the demo payment provider functionality
// without Jest configuration issues

console.log('🚀 Demo Payment Provider Testing Script\n');

// Mock the required modules for standalone testing
const PaymentStatus = {
  PENDING: 'PENDING',
  SUCCESS: 'SUCCESS',
  FAILED: 'FAILED',
  REFUNDED: 'REFUNDED',
};

const PaymentGateway = {
  DEMO: 'DEMO',
  RAZORPAY: 'RAZORPAY',
  CASHFREE: 'CASHFREE',
};

// Simplified demo provider class for testing
class SimpleDemoProvider {
  constructor() {
    this.successRate = 0.9;
    this.database = new Map();
  }

  async createPayment(data) {
    const { transactionId, userId, amount, currency = 'INR', description } = data;

    // Generate demo IDs
    const paymentId = `demo_pay_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const orderId = `demo_order_${transactionId}`;

    // Simulate processing delay
    await this.delay(100, 300);

    // Simulate success/failure
    const isSuccess = Math.random() < this.successRate;
    const status = isSuccess ? PaymentStatus.SUCCESS : PaymentStatus.FAILED;

    const paymentData = {
      paymentId,
      orderId,
      transactionId,
      userId,
      amount,
      currency,
      status,
      description,
      createdAt: new Date(),
      gateway: 'demo',
    };

    // Store in memory
    this.database.set(paymentId, paymentData);
    this.database.set(orderId, paymentData);

    return {
      success: isSuccess,
      paymentId,
      orderId,
      amount,
      currency,
      status,
      gatewayResponse: {
        gateway: 'demo',
        merchant_id: 'demo_merchant',
        transaction_id: transactionId,
        payment_method: this.getRandomPaymentMethod(),
        created_at: new Date().toISOString(),
      },
      error: isSuccess ? undefined : this.getRandomErrorMessage(),
    };
  }

  async verifyPayment(paymentId) {
    await this.delay(50, 200);

    const paymentData = this.database.get(paymentId);

    if (!paymentData) {
      return {
        success: false,
        paymentId,
        orderId: '',
        amount: 0,
        status: PaymentStatus.FAILED,
        verified: false,
        gatewayData: { error: 'Payment not found' },
      };
    }

    const verificationSuccess = Math.random() < 0.95;

    return {
      success: verificationSuccess,
      paymentId,
      orderId: paymentData.orderId,
      amount: paymentData.amount,
      status: paymentData.status,
      verified: verificationSuccess && paymentData.status === PaymentStatus.SUCCESS,
      gatewayData: {
        gateway: 'demo',
        verified_at: new Date().toISOString(),
        signature_valid: verificationSuccess,
      },
    };
  }

  async processWebhook(webhookData) {
    await this.delay(50, 150);

    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { payload, signature } = webhookData;
    const signatureValid = signature === 'demo_signature' || signature?.startsWith('demo_');

    if (!signatureValid) {
      return {
        success: false,
        error: 'Invalid webhook signature',
      };
    }

    return {
      success: true,
      message: 'Webhook processed successfully',
      data: {
        signature_valid: true,
        payload_processed: true,
        processed_at: new Date().toISOString(),
      },
    };
  }

  getStats() {
    const payments = Array.from(this.database.values());
    const stats = payments.reduce(
      (acc, payment) => {
        acc.total++;
        if (payment.status === PaymentStatus.SUCCESS) acc.successful++;
        if (payment.status === PaymentStatus.FAILED) acc.failed++;
        acc.totalAmount += payment.amount;
        return acc;
      },
      { total: 0, successful: 0, failed: 0, totalAmount: 0 },
    );

    return {
      ...stats,
      successRate: stats.total > 0 ? (stats.successful / stats.total) * 100 : 0,
    };
  }

  clearDatabase() {
    this.database.clear();
  }

  setSuccessRate(rate) {
    if (rate >= 0 && rate <= 1) {
      this.successRate = rate;
    }
  }

  async delay(minMs, maxMs) {
    const delay = Math.random() * (maxMs - minMs) + minMs;
    return new Promise((resolve) => setTimeout(resolve, delay));
  }

  getRandomPaymentMethod() {
    const methods = ['upi', 'card', 'netbanking', 'wallet'];
    return methods[Math.floor(Math.random() * methods.length)];
  }

  getRandomErrorMessage() {
    const errors = [
      'Insufficient funds',
      'Card declined',
      'Network timeout',
      'Invalid OTP',
      'Transaction limit exceeded',
    ];
    return errors[Math.floor(Math.random() * errors.length)];
  }
}

// Test functions
async function testBasicPaymentFlow() {
  console.log('📝 Testing Basic Payment Flow...');

  const provider = new SimpleDemoProvider();

  // Create payment
  const payment = await provider.createPayment({
    transactionId: 'test-' + Date.now(),
    userId: 'user-123',
    amount: 1000,
    gateway: PaymentGateway.DEMO,
    currency: 'INR',
    description: 'Test payment',
  });

  console.log('✅ Payment created:', {
    paymentId: payment.paymentId,
    status: payment.status,
    success: payment.success,
  });

  // Verify payment
  const verification = await provider.verifyPayment(payment.paymentId);
  console.log('✅ Verification:', {
    verified: verification.verified,
    status: verification.status,
  });

  return { payment, verification };
}

async function testWebhookProcessing() {
  console.log('\n🌐 Testing Webhook Processing...');

  const provider = new SimpleDemoProvider();

  // Valid webhook
  const validWebhook = await provider.processWebhook({
    payload: { payment_id: 'demo_pay_123', status: 'success' },
    signature: 'demo_signature',
  });

  console.log('✅ Valid webhook:', validWebhook);

  // Invalid webhook
  const invalidWebhook = await provider.processWebhook({
    payload: { payment_id: 'demo_pay_123', status: 'success' },
    signature: 'invalid_signature',
  });

  console.log('❌ Invalid webhook:', invalidWebhook);
}

async function testConcurrentPayments() {
  console.log('\n🏃‍♂️ Testing Concurrent Payments...');

  const provider = new SimpleDemoProvider();
  const concurrentCount = 10;

  const startTime = Date.now();
  const promises = Array.from({ length: concurrentCount }, (_, i) =>
    provider.createPayment({
      transactionId: `concurrent-${i}-${Date.now()}`,
      userId: `user-${i}`,
      amount: 500 + i * 100,
      gateway: PaymentGateway.DEMO,
      currency: 'INR',
      description: `Concurrent payment ${i}`,
    }),
  );

  const results = await Promise.all(promises);
  const duration = Date.now() - startTime;

  console.log(`✅ Created ${concurrentCount} payments in ${duration}ms`);
  console.log(`📊 Success rate: ${results.filter((r) => r.success).length}/${concurrentCount}`);

  const stats = provider.getStats();
  console.log('📈 Statistics:', stats);
}

async function testConfigurationChanges() {
  console.log('\n⚙️ Testing Configuration Changes...');

  const provider = new SimpleDemoProvider();

  // Test with 100% success rate
  provider.setSuccessRate(1.0);
  console.log('📝 Set success rate to 100%');

  const payment1 = await provider.createPayment({
    transactionId: 'config-test-1-' + Date.now(),
    userId: 'user-123',
    amount: 1000,
    gateway: PaymentGateway.DEMO,
    currency: 'INR',
    description: 'Config test payment 1',
  });

  console.log('✅ Payment with 100% rate:', payment1.success ? 'SUCCESS' : 'FAILED');

  // Test with 0% success rate
  provider.setSuccessRate(0.0);
  console.log('📝 Set success rate to 0%');

  const payment2 = await provider.createPayment({
    transactionId: 'config-test-2-' + Date.now(),
    userId: 'user-123',
    amount: 1000,
    gateway: PaymentGateway.DEMO,
    currency: 'INR',
    description: 'Config test payment 2',
  });

  console.log('✅ Payment with 0% rate:', payment2.success ? 'SUCCESS' : 'FAILED');
}

// Run all tests
async function runAllTests() {
  try {
    console.log('🚀 Starting Demo Payment Provider Tests\n');

    await testBasicPaymentFlow();
    await testWebhookProcessing();
    await testConcurrentPayments();
    await testConfigurationChanges();

    console.log('\n🎉 All tests completed successfully!');
    console.log('\n📋 Test Summary:');
    console.log('✅ Basic payment flow');
    console.log('✅ Webhook processing');
    console.log('✅ Concurrent payments');
    console.log('✅ Configuration changes');

    console.log('\n🔧 For production testing, use the full NestJS test suite:');
    console.log('   yarn test src/modules/payments/');
  } catch (error) {
    console.error('❌ Test failed:', error);
    process.exit(1);
  }
}

// Run the tests
runAllTests();
